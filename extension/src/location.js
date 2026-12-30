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

const BUS_NAME = 'org.freedesktop.GeoClue2';
const MANAGER_PATH = '/org/freedesktop/GeoClue2/Manager';
const MANAGER_INTERFACE = 'org.freedesktop.GeoClue2.Manager';
const CLIENT_INTERFACE = 'org.freedesktop.GeoClue2.Client';
const LOCATION_INTERFACE = 'org.freedesktop.GeoClue2.Location';
const PROPERTIES_INTERFACE = 'org.freedesktop.DBus.Properties';

import {
    GEOCLUE_CALL_TIMEOUT_MS,
    GEOCLUE_LOOKUP_TIMEOUT_SECONDS,
} from './constants.js';


export class GeoClueLocation {
    constructor(connection = null, name) {
        this._connection = connection;
        this._name = name;
        this._cancellable = null;
        this._timeoutId = 0;
    }

    cancel() {
        this._cancellable?.cancel();
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
    }

    _call(path, iface, method, parameters, cancellable) {
        this._connection ??= Gio.DBus.system;

        return new Promise((resolve, reject) => {
            this._connection.call(
                BUS_NAME, path, iface, method, parameters, null,
                Gio.DBusCallFlags.NONE, GEOCLUE_CALL_TIMEOUT_MS, cancellable,
                (connection, result) => {
                    try {
                        resolve(connection.call_finish(result).deep_unpack());
                    } catch (error) {
                        reject(error);
                    }
                },
            );
        });
    }

    async getCoordinates(accuracyLevel = 4) {
        this.cancel();

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;

        let timedOut = false;
        this._timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            GEOCLUE_LOOKUP_TIMEOUT_SECONDS,
            () => {
                timedOut = true;
                this._timeoutId = 0;
                cancellable.cancel();
                return GLib.SOURCE_REMOVE;
            },
        );

        let clientPath = null;
        let subscription = 0;
        let locationPath = null;
        let onLocation = null;

        try {
            [clientPath] = await this._call(
                MANAGER_PATH, MANAGER_INTERFACE, 'CreateClient', null, null,
            );

            if (cancellable.is_cancelled())
                throw new Error('Location lookup was cancelled');

            subscription = this._connection.signal_subscribe(
                BUS_NAME, CLIENT_INTERFACE, 'LocationUpdated', clientPath, null, Gio.DBusSignalFlags.NONE,
                (_connection, _sender, _path, _interface, _signal, parameters) => {
                    const [, updatedPath] = parameters.deep_unpack();
                    if (updatedPath !== '/') {
                        locationPath = updatedPath;
                        onLocation?.(updatedPath);
                    }
                },
            );

            // gnome shell id
            await this._call(clientPath, PROPERTIES_INTERFACE, 'Set', new GLib.Variant(
                '(ssv)', [CLIENT_INTERFACE, 'DesktopId',
                    new GLib.Variant('s', 'org.gnome.Shell')],
            ), cancellable);

            await this._call(clientPath, PROPERTIES_INTERFACE, 'Set', new GLib.Variant(
                '(ssv)', [CLIENT_INTERFACE, 'RequestedAccuracyLevel',
                    new GLib.Variant('u', accuracyLevel)],
            ), cancellable);

            await this._call(clientPath, CLIENT_INTERFACE, 'Start', null, cancellable);

            const [location] = await this._call(
                clientPath, PROPERTIES_INTERFACE, 'Get', new GLib.Variant(
                    '(ss)', [CLIENT_INTERFACE, 'Location'],
                ),
                cancellable,
            );

            const currentPath = location.deep_unpack();
            if (currentPath !== '/')
                locationPath = currentPath;

            if (!locationPath) {
                locationPath = await new Promise((resolve, reject) => {
                    if (cancellable.is_cancelled()) {
                        reject(new Error('Location lookup was cancelled'));
                        return;
                    }

                    const cancelId = cancellable.connect(() => {
                        reject(new Error('Location lookup was cancelled'));
                    });
                    onLocation = path => {
                        cancellable.disconnect(cancelId);
                        resolve(path);
                    };
                });
            }

            const [properties] = await this._call(
                locationPath, PROPERTIES_INTERFACE, 'GetAll', new GLib.Variant(
                    '(s)', [LOCATION_INTERFACE],
                ),
                cancellable,
            );

            const latitude = properties.Latitude?.deep_unpack();
            const longitude = properties.Longitude?.deep_unpack();
            if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
                !Number.isFinite(longitude) || longitude < -180 || longitude > 180)
                throw new Error('GeoClue returned invalid coordinates');

            return { latitude, longitude };
        } catch (error) {
            if (timedOut)
                throw new Error('GeoClue location lookup timed out', { cause: error });

            throw error;
        } finally {
            if (this._timeoutId) {
                GLib.source_remove(this._timeoutId);
                this._timeoutId = 0;
            }

            if (subscription)
                this._connection.signal_unsubscribe(subscription);

            if (clientPath) {
                try {
                    await this._call(
                        MANAGER_PATH,
                        MANAGER_INTERFACE,
                        'DeleteClient',
                        new GLib.Variant(
                            '(o)', [clientPath],
                        ),
                        null,
                    );
                } catch (error) {
                    console.warn(`${this._name}: could not release GeoClue client: ${error.message}`);
                }
            }

            if (this._cancellable === cancellable)
                this._cancellable = null;
        }
    }
}
