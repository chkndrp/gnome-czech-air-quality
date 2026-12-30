/*
 * A gnome extension to show current czech air quality index on the top bar
 * Copyright (C) 2027 chkndrp
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
*/

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

import { combineChmiData } from './chmi.js';
import {
    CACHE_DIRECTORY_NAME,
    CACHE_FILE_NAME,
    CACHE_TTL_MS,
    CHMI_DATA_URL,
    CHMI_METADATA_URL,
    GEOCODE_REQUEST_DELAY_MS,
    NOMINATIM_CACHE_FILE_NAME,
    NOMINATIM_SEARCH_URL,
    getUserAgent,
} from './constants.js';


export class AirQualityNetwork {
    constructor(settings, metadata = {}) {
        this._settings = settings;
        this._name = metadata.name;
        this._userAgent = getUserAgent(metadata);
        this._cacheFile = Gio.File.new_for_path(
            GLib.build_filenamev([
                GLib.get_user_cache_dir(),
                CACHE_DIRECTORY_NAME,
                CACHE_FILE_NAME,
            ]),
        );
        this._nominatimCacheFile = Gio.File.new_for_path(
            GLib.build_filenamev([
                GLib.get_user_cache_dir(),
                CACHE_DIRECTORY_NAME,
                NOMINATIM_CACHE_FILE_NAME,
            ]),
        );
        this._cache = undefined;
        this._nominatimCache = undefined;
        this._geocodeWaitSource = 0;
        this._createSessions();
    }

    abort() {
        if (this._geocodeWaitSource) {
            GLib.source_remove(this._geocodeWaitSource);
            this._geocodeWaitSource = 0;
        }
        if (this._geocodeWaitResolve) {
            this._geocodeWaitResolve();
            this._geocodeWaitResolve = null;
        }

        this._session?.abort();
        this._geocodeSession?.abort();

        this._session = null;
        this._geocodeSession = null;
    }

    resetSessions() {
        this.abort();
        this._createSessions();
    }

    clearMemoryCache() {
        this._cache = undefined;
        this._nominatimCache = undefined;
    }

    _createSessions() {
        this._session = new Soup.Session({
            timeout: this._settings.get_int('request-timeout-seconds'),
            user_agent: this._userAgent,
        });
        this._geocodeSession = new Soup.Session({
            timeout: this._settings.get_int('nominatim-timeout-seconds'),
            user_agent: this._userAgent,
        });
    }

    async _fetchResponse(session, url, accept, etag = null, force = false) {
        const message = Soup.Message.new('GET', url);
        message.request_headers.append('Accept', accept);

        if (etag)
            message.request_headers.append('If-None-Match', etag);

        if (force)
            message.request_headers.append('Cache-Control', 'no-cache');

        return new Promise((resolve, reject) => {
            session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (httpSession, result) => {
                try {
                    const bytes = httpSession.send_and_read_finish(result);
                    const status = message.get_status();
                    const text = new TextDecoder().decode(bytes.get_data());

                    if ((status < 200 || status >= 300) && status !== 304)
                        throw new Error(`Request failed with HTTP ${status}: ${url}`);

                    resolve({
                        status,
                        text,
                        etag: message.response_headers.get_one('ETag'),
                    });
                } catch (error) {
                    reject(error);
                }
            });
        });
    }

    _readCache() {
        if (this._settings.get_boolean('disable-caching'))
            return null;

        if (this._cache !== undefined)
            return this._cache;

        try {
            if (!this._cacheFile.query_exists(null)) {
                this._cache = null;
                return null;
            }

            const [success, contents] = this._cacheFile.load_contents(null);
            if (!success) {
                this._cache = null;
                return null;
            }

            const cache = JSON.parse(new TextDecoder().decode(contents));
            if (typeof cache.csv !== 'string' || !cache.metadata || !cache.savedAt)
                throw new Error('Incomplete CHMI cache');

            this._cache = cache;
            return cache;
        } catch (error) {
            console.warn(`${this._name}: could not read cached data: ${error.message}`);
            this._cache = null;

            return null;
        }
    }

    _writeCache(cache) {
        if (this._settings.get_boolean('disable-caching'))
            return;

        try {
            const cacheDirectory = GLib.path_get_dirname(this._cacheFile.get_path());

            GLib.mkdir_with_parents(cacheDirectory, 0o700);
            this._cacheFile.replace_contents(
                JSON.stringify(cache),
                null,
                false,
                Gio.FileCreateFlags.PRIVATE,
                null,
            );

            this._cache = cache;
        } catch (error) {
            console.warn(`${this._name}: could not save cached data: ${error.message}`);
        }
    }

    _nominatimCacheKey(city) {
        return city.trim().toLocaleLowerCase();
    }

    _readNominatimCache() {
        if (this._settings.get_boolean('disable-caching'))
            return null;

        if (this._nominatimCache !== undefined)
            return this._nominatimCache;

        try {
            if (!this._nominatimCacheFile.query_exists(null)) {
                this._nominatimCache = {};
                return this._nominatimCache;
            }

            const [success, contents] = this._nominatimCacheFile.load_contents(null);
            if (!success) {
                this._nominatimCache = {};
                return this._nominatimCache;
            }

            const cache = JSON.parse(new TextDecoder().decode(contents));
            if (!cache || typeof cache !== 'object' || Array.isArray(cache))
                throw new Error('Invalid Nominatim cache');

            this._nominatimCache = cache;
            return cache;
        } catch (error) {
            console.warn(`${this._name}: could not read Nominatim cache: ${error.message}`);
            this._nominatimCache = {};

            return this._nominatimCache;
        }
    }

    _writeNominatimCache(city, coordinates) {
        if (this._settings.get_boolean('disable-caching'))
            return;

        try {
            const cacheDirectory = GLib.path_get_dirname(this._nominatimCacheFile.get_path());
            const cache = this._readNominatimCache() ?? {};
            cache[this._nominatimCacheKey(city)] = coordinates;

            GLib.mkdir_with_parents(cacheDirectory, 0o700);
            this._nominatimCacheFile.replace_contents(
                JSON.stringify(cache),
                null,
                false,
                Gio.FileCreateFlags.PRIVATE,
                null,
            );

            this._nominatimCache = cache;
        } catch (error) {
            console.warn(`${this._name}: could not save Nominatim cache: ${error.message}`);
        }
    }

    async fetchChmiData({ force = false } = {}) {
        const session = this._session;
        if (!session)
            throw new Error('CHMI network client is not active');

        const cachingEnabled = !this._settings.get_boolean('disable-caching');
        const cache = cachingEnabled ? this._readCache() : null;
        const cacheAge = cache ? Date.now() - Date.parse(cache.savedAt) : Infinity;

        if (!force && cache && Number.isFinite(cacheAge) && cacheAge < CACHE_TTL_MS) {
            return {
                data: combineChmiData(cache.metadata, cache.csv),
                actualizedAt: new Date(cache.savedAt),
                reuseReason: 'fresh',
            };
        }

        try {
            const [metadataResponse, csvResponse] = await Promise.all([
                this._fetchResponse(
                    session,
                    CHMI_METADATA_URL,
                    'application/json',
                    force ? null : cache?.etags?.metadata,
                    force,
                ),
                this._fetchResponse(
                    session,
                    CHMI_DATA_URL,
                    'text/csv',
                    force ? null : cache?.etags?.csv,
                    force,
                ),
            ]);

            if (force && (metadataResponse.status === 304 || csvResponse.status === 304))
                throw new Error('CHMI returned an unchanged response to a forced refresh');

            const metadata = metadataResponse.status === 304
                ? cache?.metadata
                : JSON.parse(metadataResponse.text);
            const csv = csvResponse.status === 304 ? cache?.csv : csvResponse.text;

            if (!metadata || typeof csv !== 'string')
                throw new Error('CHMI returned an unchanged response without cached data');

            const actualizedAt = new Date();
            const data = combineChmiData(metadata, csv);

            if (cachingEnabled) {
                this._writeCache({
                    metadata,
                    csv,
                    savedAt: actualizedAt.toISOString(),
                    etags: {
                        metadata: metadataResponse.etag ??
                            (metadataResponse.status === 304 ? cache?.etags?.metadata : null) ?? null,
                        csv: csvResponse.etag ??
                            (csvResponse.status === 304 ? cache?.etags?.csv : null) ?? null,
                    },
                });
            }

            const unchanged = cache && !force &&
                [metadataResponse, csvResponse].every((response, index) => {
                    const etag = index === 0 ? cache.etags?.metadata : cache.etags?.csv;
                    return response.status === 304 || (etag && response.etag === etag);
                });
            return { data, actualizedAt, reuseReason: unchanged ? 'unchanged' : null };
        } catch (error) {
            if (!cache || force)
                throw error;

            console.warn(`${this._name}: using CHMI cache after refresh failed: ${error.message}`);
            return {
                data: combineChmiData(cache.metadata, cache.csv),
                actualizedAt: new Date(cache.savedAt),
            };
        }
    }

    async geocodeCity(city) {
        const session = this._geocodeSession;
        if (!session)
            throw new Error('Geocoding network client is not active');

        const trimmedCity = city.trim();
        if (!trimmedCity)
            return null;

        const cache = this._readNominatimCache();
        const cachedCoordinates = cache?.[this._nominatimCacheKey(trimmedCity)];
        if (cachedCoordinates &&
            Number.isFinite(cachedCoordinates.latitude) &&
            Number.isFinite(cachedCoordinates.longitude)) {
            return cachedCoordinates;
        }

        const waitMilliseconds =
            GEOCODE_REQUEST_DELAY_MS - (Date.now() - (this._lastGeocodeAt ?? 0));

        if (waitMilliseconds > 0) {
            await new Promise(resolve => {
                this._geocodeWaitResolve = resolve;
                this._geocodeWaitSource = GLib.timeout_add(
                    GLib.PRIORITY_DEFAULT,
                    waitMilliseconds,
                    () => {
                        this._geocodeWaitSource = 0;
                        this._geocodeWaitResolve = null;
                        resolve();
                        return GLib.SOURCE_REMOVE;
                    },
                );
            });
        }
        this._lastGeocodeAt = Date.now();

        const query = encodeURIComponent(`${trimmedCity}, Czechia`);
        const url = `${NOMINATIM_SEARCH_URL}?format=jsonv2&limit=1&countrycodes=cz&q=${query}`;
        const response = await this._fetchResponse(session, url, 'application/json');
        const results = JSON.parse(response.text);

        if (!Array.isArray(results) || results.length === 0)
            return null;

        const latitude = Number(results[0].lat);
        const longitude = Number(results[0].lon);

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
            return null;

        const coordinates = { latitude, longitude };
        this._writeNominatimCache(trimmedCity, coordinates);

        return coordinates;
    }
}
