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

export const USER_AGENT_NAME = 'gnome-czech-air-quality';
export function getUserAgent(metadata = {}) {
    const version = metadata['version-name'] ?? metadata.version ?? 'unknown';
    const url = metadata.url ? ` (${metadata.url})` : '';

    return `${USER_AGENT_NAME}/${version}${url}`;
}

// https://creativecommons.org/licenses/by/4.0/
export const CHMI_SOURCE_URL = 
    'https://opendata.chmi.cz/';
export const CHMI_DATA_URL =
    'https://opendata.chmi.cz/air_quality/now/data/airquality_1h_avg_CZ.csv';
export const CHMI_METADATA_URL =
    'https://opendata.chmi.cz/air_quality/now/metadata/metadata.json';
export const NOMINATIM_SEARCH_URL =
    'https://nominatim.openstreetmap.org/search';

export const CACHE_DIRECTORY_NAME = 'gnome-air-quality';
export const CACHE_FILE_NAME = '.chmi-cache.json';
export const NOMINATIM_CACHE_FILE_NAME = '.nominatim-cache.json';

export const CACHE_TTL_MS = 20 * 60 * 1000;
export const GEOCODE_REQUEST_DELAY_MS = 1000;
export const CITY_CHANGE_DELAY_MS = 750;
export const GEOCLUE_LOOKUP_TIMEOUT_SECONDS = 30;
export const GEOCLUE_CALL_TIMEOUT_MS = 30000;

export const SYSTEM_LOCATION_SCHEMA_ID =
    'org.gnome.system.location';

export const AQI_COLORS = {
    0: '#9a9a9a',
    1: '#8caf63',
    2: '#d3bd4b',
    3: '#df963e',
    4: '#d96c47',
    5: '#bb5151',
    6: '#8e4a67',
};

export const EAQI_LEVELS = {
    0: 'Error/N/A',
    1: 'Good',
    2: 'Fair',
    3: 'Moderate',
    4: 'Poor',
    5: 'Very Poor',
    6: 'Extremely Poor',
};

// https://eeadata.github.io/AQ.Documentation.AggregationGuide/chapters/08_aqi.html
export const EAQI_BANDS = {
    PM10: [15, 45, 120, 195, 270],
    PM2_5: [5, 15, 50, 90, 140],
    O3: [60, 100, 120, 160, 180],
    NO2: [10, 25, 60, 100, 150],
    SO2: [20, 40, 125, 190, 275],
};

// [bundled adwaita icons, gnome built-in legacy icons]
export const AQI_ICONS = {
    0: ['emote-plain-symbolic', 'face-plain-symbolic'],
    1: ['emote-smile-symbolic', 'face-smile-symbolic'],
    2: ['emote-smile-symbolic', 'face-smile-symbolic'],
    3: ['emote-plain-symbolic', 'face-plain-symbolic'],
    4: ['emote-shutmouth-symbolic', 'face-shutmouth-symbolic'],
    5: ['emote-shutmouth-symbolic', 'face-shutmouth-symbolic'],
    6: ['emote-sick-symbolic', 'face-sick-symbolic'],
};
