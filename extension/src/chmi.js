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

import {
    EAQI_BANDS,
    EAQI_LEVELS,
} from './constants.js';


export function parseCsv(csvText) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let index = 0; index < csvText.length; index++) {
        const character = csvText[index];

        if (inQuotes) {
            if (character === '"' && csvText[index + 1] === '"') {
                field += '"';
                index++;
            } else if (character === '"') {
                inQuotes = false;
            } else {
                field += character;
            }
        } else if (character === '"' && field.length === 0) {
            inQuotes = true;
        } else if (character === ',') {
            row.push(field);
            field = '';
        } else if (character === '\n') {
            row.push(field.replace(/\r$/, ''));

            if (row.some(value => value !== ''))
                rows.push(row);

            row = [];
            field = '';
        } else {
            field += character;
        }
    }

    if (field || row.length > 0) {
        row.push(field.replace(/\r$/, ''));
        rows.push(row);
    }

    const headers = (rows.shift() ?? []).map((header, index) =>
        (index === 0 ? header.replace(/^\uFEFF/, '') : header).trim(),
    );

    return rows.map(values => Object.fromEntries(
        headers.map((header, index) => [header, (values[index] ?? '').trim()]),
    ));
}

export function combineChmiData(metadata, csvText) {
    const localities = metadata?.data?.Localities;
    if (!Array.isArray(localities))
        throw new Error('CHMI metadata does not contain a localities list');

    const data = {
        localities: [],
        measurements: {},
        components: {},
    };

    for (const locality of localities) {
        const rawLatitude = locality.Localization?.LatAsNumber;
        const rawLongitude = locality.Localization?.LonAsNumber;
        if (rawLatitude === null || rawLatitude === undefined || rawLatitude === '' ||
            rawLongitude === null || rawLongitude === undefined || rawLongitude === '')
            continue;

        const latitude = Number(rawLatitude);
        const longitude = Number(rawLongitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
            continue;

        const station = {
            name: locality.Name ?? 'Unknown station',
            code: locality.LocalityCode,
            region: locality.BasicInfo?.Region ?? '',
            latitude,
            longitude,
            registrations: [],
        };

        for (const program of locality.MeasuringPrograms ?? []) {
            for (const measurement of program.Measurements ?? []) {
                const registration = measurement.IdRegistration;
                if (registration === undefined || registration === null)
                    continue;

                const key = String(registration);
                station.registrations.push(key);

                data.components[key] = {
                    code: measurement.ComponentCode,
                    name: measurement.ComponentName,
                    unit: measurement.UnitAsUNICODE || measurement.UnitAsASCII || '',
                };
            }
        }

        data.localities.push(station);
    }

    for (const row of parseCsv(csvText)) {
        const registration = row.idRegistration;
        if (!registration)
            continue;

        if (!data.measurements[registration])
            data.measurements[registration] = [];

        data.measurements[registration].push({
            startTime: row.startTime ?? '',
            value: row.value ?? '',
        });
    }

    return data;
}

export function isValidMeasurement(value) {
    if (value === null || value === undefined || value === '')
        return false;

    const numericValue = Number(value);
    return Number.isFinite(numericValue) && numericValue >= 1.1;
}

export function getSubIndex(pollutantCode, concentration) {
    const numericValue = Number(concentration);
    const thresholds = EAQI_BANDS[pollutantCode?.toUpperCase()];
    if (!Number.isFinite(numericValue) || numericValue < 0 || !thresholds)
        return 0;

    const thresholdIndex = thresholds.findIndex(threshold => numericValue <= threshold);
    return thresholdIndex === -1 ? 6 : thresholdIndex + 1;
}

function distanceInKm(latitudeA, longitudeA, latitudeB, longitudeB) {
    const radians = degrees => degrees * Math.PI / 180;
    const latitudeDelta = radians(latitudeB - latitudeA);
    const longitudeDelta = radians(longitudeB - longitudeA);

    const arc = Math.sin(latitudeDelta / 2) ** 2 +
        Math.cos(radians(latitudeA)) * Math.cos(radians(latitudeB)) *
        Math.sin(longitudeDelta / 2) ** 2;

    return 6371.0088 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

export function findNearbyStations(cityName, coordinates, stations, limit = 20) {
    const searchText = cityName.toLocaleLowerCase();
    const directMatches = searchText
        ? stations.filter(station => station.name.toLocaleLowerCase().includes(searchText))
        : [];

    if (!coordinates && directMatches.length === 0)
        return [];

    const candidates = coordinates
        ? stations.map(station => ({
            station,
            distanceKm: distanceInKm(
                coordinates.latitude,
                coordinates.longitude,
                station.latitude,
                station.longitude,
            ),
        }))
        : directMatches.map(station => ({ station, distanceKm: 0 }));

    for (const match of directMatches) {
        if (!candidates.some(candidate => candidate.station === match))
            candidates.push({ station: match, distanceKm: 0 });
        else {
            const candidate = candidates.find(item => item.station === match);
            candidate.distanceKm = 0;
        }
    }

    return candidates
        .sort((first, second) => first.distanceKm - second.distanceKm)
        .slice(0, limit);
}

function stationMeasurements(station, data) {
    return station.registrations.flatMap(registration => {
        const component = data.components[registration];
        const observations = data.measurements[registration];
        if (!component || !observations?.length)
            return [];

        const observation = observations[observations.length - 1];
        return [{ ...component, value: observation.value, startTime: observation.startTime }];
    });
}

export function buildAirQualityReport(
    cityName,
    coordinates,
    data,
    actualizedAt = new Date(),
    stationLimit = 20,
    regionFilter = '',
) {
    const city = cityName || 'Current location';
    const region = regionFilter.trim().toLocaleLowerCase();
    const stations = region
        ? data.localities.filter(station => station.region.toLocaleLowerCase() === region)
        : data.localities;

    const nearby = findNearbyStations(cityName, coordinates, stations, stationLimit);
    if (nearby.length === 0)
        throw new Error(`No CHMI station could be found near "${city}"`);

    const readingsByStation = nearby.map(({ station, distanceKm: distance }) => ({
        station,
        distanceKm: distance,
        measurements: stationMeasurements(station, data),
    }));
    const primary = readingsByStation.find(item =>
        item.measurements.some(measurement => isValidMeasurement(measurement.value)),
    ) ?? readingsByStation[0];

    const measurementsByCode = new Map();

    for (const stationReadings of readingsByStation) {
        for (const measurement of stationReadings.measurements) {
            const code = measurement.code?.toUpperCase();
            if (!code || measurementsByCode.has(code) || !isValidMeasurement(measurement.value))
                continue;

            const value = Number(measurement.value);
            measurementsByCode.set(code, {
                code,
                name: measurement.name || code,
                unit: measurement.unit,
                value,
                subIndex: getSubIndex(code, value),
                stationName: stationReadings.station.name,
                startTime: measurement.startTime,
            });
        }
    }

    const measurements = [...measurementsByCode.values()]
        .sort((first, second) => first.code.localeCompare(second.code));
    const index = measurements.reduce((highest, measurement) =>
        Math.max(highest, measurement.subIndex), 0);

    return {
        city,
        stationName: primary.station.name,
        distanceKm: primary.distanceKm,
        index,
        description: EAQI_LEVELS[index],
        measurements,
        actualizedAt: actualizedAt.toISOString(),
    };
}
