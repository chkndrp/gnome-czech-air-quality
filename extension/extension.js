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

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { buildAirQualityReport } from './src/chmi.js';
import { getBundledIcon } from './src/icons.js';
import { GeoClueLocation } from './src/location.js';
import { AirQualityNetwork } from './src/network.js';
import {
    CITY_CHANGE_DELAY_MS,
    SYSTEM_LOCATION_SCHEMA_ID,
    AQI_COLORS,
    AQI_ICONS,
    CHMI_SOURCE_URL,
} from './src/constants.js';


function getAqiIconNames(index, style) {
    const icons = AQI_ICONS[index] ?? AQI_ICONS[0];
    switch (style) {
        case 'adwaita':
            return [icons[0]];
        case 'legacy':
            return [icons[1]];
        default:
            throw new Error(`Unknown icon style: ${style}`);
    }
}

function getAqiIcon(index, style, extensionDir, extensionName) {
    const names = getAqiIconNames(index, style);

    if (style === 'legacy')
        return Gio.ThemedIcon.new_from_names(names);

    return getBundledIcon(extensionDir, names[0], extensionName);
}

export default class AirQualityExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._network = new AirQualityNetwork(this._settings, this.metadata);
        this._location = new GeoClueLocation(null, this.metadata.name);
        this._systemLocationSettings = new Gio.Settings({
            schema_id: SYSTEM_LOCATION_SCHEMA_ID,
        });
        this._menuSignals = [];

        const systemLocationChanged = () => {
            if (this._settings.get_boolean('automatic-location'))
                this._resetLocationAndRefresh();
        };
        this._systemLocationSignals = [
            this._systemLocationSettings.connect('changed::enabled', systemLocationChanged),
            this._systemLocationSettings.connect('changed::max-accuracy-level', systemLocationChanged),
        ];

        this._indicator = new PanelMenu.Button(0.0, 'Air Quality');
        this._panelLayout = new St.BoxLayout();
        this._panelIcon = new St.Icon({
            gicon: getBundledIcon(this.dir, 'wind-symbolic', this.metadata.name),
            style_class: 'system-status-icon',
        });
        this._panelLabel = new St.Label({
            text: 'AQI --',
            y_align: Clutter.ActorAlign.CENTER,
            y_expand: true,
        });

        this._panelLayout.add_child(this._panelIcon);
        this._panelLayout.add_child(this._panelLabel);
        this._indicator.add_child(this._panelLayout);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'center');

        this._settingsSignals = [];
        this._settingsSignals.push(this._settings.connect('changed::city-name', () => {
            if (this._settings.get_boolean('automatic-location'))
                return;

            this._requestGeneration = (this._requestGeneration ?? 0) + 1;
            this._geocodedCity = null;
            this._coordinates = null;

            if (this._cityChangeTimeout)
                GLib.source_remove(this._cityChangeTimeout);

            this._cityChangeTimeout = GLib.timeout_add(
                GLib.PRIORITY_DEFAULT,
                CITY_CHANGE_DELAY_MS,
                () => {
                    this._cityChangeTimeout = 0;
                    this._report = null;
                    this._error = null;
                    void this._refresh();
                    return GLib.SOURCE_REMOVE;
                },
            );
        }));

        this._settingsSignals.push(this._settings.connect(
            'changed::refresh-interval-minutes',
            () => this._scheduleRefresh(),
        ));
        this._settingsSignals.push(this._settings.connect('changed::auto-load', () => {
            this._scheduleRefresh();
            if (this._settings.get_boolean('auto-load'))
                void this._refresh();
        }));
        this._settingsSignals.push(this._settings.connect(
            'changed::neighbor-station-limit',
            () => void this._refresh(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::region-filter',
            () => void this._refresh(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::automatic-location',
            () => this._resetLocationAndRefresh(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::nominatim-timeout-seconds',
            () => this._resetSessionsAndRefresh(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::request-timeout-seconds',
            () => this._resetSessionsAndRefresh(),
        ));
        this._settingsSignals.push(this._settings.connect('changed::disable-caching', () => {
            this._network.clearMemoryCache();
            void this._refresh();
        }));
        this._settingsSignals.push(this._settings.connect(
            'changed::show-pollutants',
            () => this._render(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::show-panel-index',
            () => this._render(),
        ));
        this._settingsSignals.push(this._settings.connect(
            'changed::icon-style',
            () => this._render(),
        ));
        this._scheduleRefresh();

        if (this._settings.get_boolean('auto-load'))
            void this._refresh();
        else {
            this._error = 'Automatic loading is disabled. Click "Refresh now" to load data';
            this._render();
        }
    }

    disable() {
        this._requestGeneration = (this._requestGeneration ?? 0) + 1;

        if (this._refreshTimer) {
            GLib.source_remove(this._refreshTimer);
            this._refreshTimer = 0;
        }

        if (this._cityChangeTimeout) {
            GLib.source_remove(this._cityChangeTimeout);
            this._cityChangeTimeout = 0;
        }

        this._disconnectMenuSignals();
        this._refreshItem = null;
        this._preferencesItem = null;
        this._settingsSignals?.forEach(signal => this._settings?.disconnect(signal));
        this._settingsSignals = [];
        this._systemLocationSignals?.forEach(signal => this._systemLocationSettings?.disconnect(signal));
        this._systemLocationSettings = null;
        this._systemLocationSignals = [];
        this._location?.cancel();
        this._location = null;

        this._notificationSource?.destroy();
        this._notificationSource = null;
        this._refreshNotification = null;
        this._refreshWarning = null;
        this._network?.abort();
        this._network?.clearMemoryCache();
        this._network = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._panelLayout = null;
        this._panelIcon = null;
        this._panelLabel = null;
        this._settings = null;
        this._report = null;
        this._coordinates = null;
        this._geocodedCity = null;
        this._error = null;
    }

    _resetSessionsAndRefresh() {
        this._requestGeneration = (this._requestGeneration ?? 0) + 1;
        this._location.cancel();
        this._network.resetSessions();

        if (this._settings.get_boolean('auto-load'))
            void this._refresh();
    }

    _resetLocationAndRefresh() {
        this._requestGeneration = (this._requestGeneration ?? 0) + 1;
        this._location.cancel();

        if (this._cityChangeTimeout) {
            GLib.source_remove(this._cityChangeTimeout);
            this._cityChangeTimeout = 0;
        }

        this._coordinates = null;
        this._geocodedCity = null;
        this._report = null;
        this._error = null;
        this._render();

        void this._refresh();
    }

    _scheduleRefresh() {
        if (this._refreshTimer)
            GLib.source_remove(this._refreshTimer);

        this._refreshTimer = 0;

        if (!this._settings.get_boolean('auto-load'))
            return;

        const minutes = this._settings.get_int('refresh-interval-minutes');
        this._refreshTimer = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            minutes * 60,
            () => {
                void this._refresh();
                return GLib.SOURCE_CONTINUE;
            },
        );
    }

    async _refresh({ manual = false, force = false } = {}) {
        if (!this._network || !this._settings)
            return;

        const generation = (this._requestGeneration ?? 0) + 1;
        this._requestGeneration = generation;

        this._refreshNotification?.destroy();
        this._refreshNotification = null;
        this._refreshWarning = null;
        this._location.cancel();

        const automaticLocation = this._settings.get_boolean('automatic-location');
        const city = automaticLocation ? '' : this._settings.get_string('city-name').trim();

        try {
            if (!automaticLocation && !city)
                throw new Error('Set a city in settings');

            if (automaticLocation && !this._systemLocationSettings.get_boolean('enabled'))
                throw new Error('Enable system location services or enter a city in settings');

            const { data, actualizedAt, reuseReason } = await this._network.fetchChmiData({ force });
            if (generation !== this._requestGeneration)
                return;

            let coordinates;

            if (automaticLocation) {
                try {
                    const accuracy = this._systemLocationSettings.get_string('max-accuracy-level') === 'country'
                        ? 1 : 4;

                    coordinates = await this._location.getCoordinates(accuracy);
                } catch (error) {
                    throw new Error(`GeoClue location lookup failed: ${error.message}. ` +
                        'Enter a city in Settings to use manual location', { cause: error });
                }
            } else if (this._geocodedCity === city && this._coordinates) {
                coordinates = this._coordinates;
            } else {
                try {
                    coordinates = await this._network.geocodeCity(city);
                } catch (error) {
                    throw new Error(`Nominatim city lookup failed: ${error.message}`, { cause: error });
                }

                if (!coordinates)
                    throw new Error(`Nominatim could not find "${city}" in Czechia`);

                if (generation !== this._requestGeneration)
                    return;

                this._coordinates = coordinates;
                this._geocodedCity = city;
            }

            if (generation !== this._requestGeneration)
                return;

            this._report = buildAirQualityReport(
                city,
                coordinates,
                data,
                actualizedAt,
                this._settings.get_int('neighbor-station-limit'),
                this._settings.get_string('region-filter'),
            );

            this._error = null;
            if (manual && reuseReason) {
                this._refreshWarning = reuseReason === 'fresh'
                    ? 'Cached data is less than 20 minutes old'
                    : 'Server data is unchanged (ETag match)';
                this._notifyRefreshWarning();
            }
        } catch (error) {
            if (generation !== this._requestGeneration)
                return;

            this._error = error.message;
            console.error(`${this.metadata.name}: ${error.message}`);
        }

        if (generation === this._requestGeneration)
            this._render();
    }

    _notifyRefreshWarning() {
        if (!this._notificationSource) {
            const source = new MessageTray.Source({
                title: this.metadata.name,
                icon: getBundledIcon(this.dir, 'wind-symbolic', this.metadata.name),
            });

            source.connect('destroy', () => {
                if (this._notificationSource === source)
                    this._notificationSource = null;
            });

            this._notificationSource = source;
            Main.messageTray.add(source);
        }

        const notification = new MessageTray.Notification({
            source: this._notificationSource,
            title: 'Refresh skipped',
            body: this._refreshWarning,
        });

        notification.addAction('Force Refresh', () => {
            this._refreshNotification = null;
            void this._refresh({ force: true });
        });

        notification.connect('destroy', () => {
            if (this._refreshNotification === notification)
                this._refreshNotification = null;
        });

        this._refreshNotification = notification;
        this._notificationSource.addNotification(notification);
    }

    _addMenuRow(text, { bold = false } = {}) {
        const row = new PopupMenu.PopupMenuItem(text, {
            reactive: false,
            can_focus: false,
        });

        if (bold)
            row.label.set_style('font-weight: bold;');

        this._indicator.menu.addMenuItem(row);
    }

    _addMenuLink(text, uri) {
        const row = new PopupMenu.PopupMenuItem(text);
        const signalId = row.connect('activate', () => {
            try {
                Gio.AppInfo.launch_default_for_uri(uri, null);
            } catch (error) {
                console.error(`${this.metadata.name}: could not open ${uri}: ${error.message}`);
            }
        });

        this._menuSignals.push({ item: row, signalId });
        this._indicator.menu.addMenuItem(row);
    }

    _disconnectMenuSignals() {
        this._menuSignals?.forEach(({ item, signalId }) => item.disconnect(signalId));
        this._menuSignals = [];
    }

    _render() {
        const report = this._report;

        this._panelIcon.gicon = getAqiIcon(
            report?.index ?? 0,
            this._settings.get_string('icon-style'),
            this.dir,
            this.metadata.name,
        );

        if (report) {
            const showIndex = this._settings.get_boolean('show-panel-index');

            this._panelLabel.set_text(showIndex
                ? `AQI ${report.index || '--'}`
                : report.description);
            this._panelIcon.set_style(`color: ${AQI_COLORS[report.index]};`);
            this._panelLabel.set_style(`font-weight: bold; color: ${AQI_COLORS[report.index]};`);
        } else {
            this._panelLabel.set_text('AQI !');
            this._panelIcon.set_style(`color: ${AQI_COLORS[0]};`);
            this._panelLabel.set_style(`font-weight: bold; color: ${AQI_COLORS[0]};`);
        }

        this._disconnectMenuSignals();
        this._refreshItem = null;
        this._preferencesItem = null;
        this._indicator.menu.removeAll();

        if (report) {
            this._addMenuRow(`EAQI ${report.index} - ${report.description} - ${report.city}`, { bold: true });
            this._addMenuRow(`Station: ${report.stationName} (${report.distanceKm.toFixed(1)} km)`);
            this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

            if (!this._settings.get_boolean('show-pollutants')) {
                this._addMenuRow('Pollutant readings hidden in preferences');
            } else if (report.measurements.length === 0) {
                this._addMenuRow('No valid pollutant readings are available');
            } else {
                for (const measurement of report.measurements) {
                    const value = measurement.value.toLocaleString(undefined, {
                        maximumFractionDigits: 1,
                    });

                    const source = measurement.stationName === report.stationName
                        ? ''
                        : ` - ${measurement.stationName}`;

                    this._addMenuRow(
                        `${measurement.code}: ${value} ${measurement.unit}${source}`,
                    );
                }
            }

            this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            this._addMenuRow(`Updated: ${new Date(report.actualizedAt).toLocaleString()}`);
            this._addMenuLink('Source: CHMI OpenData', CHMI_SOURCE_URL);
        } else {
            this._addMenuRow(this._error ?? 'Loading air quality data...');
        }

        if (this._error && report)
            this._addMenuRow(`Refresh failed: ${this._error}`);

        this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._refreshItem = new PopupMenu.PopupMenuItem('Refresh now');
        const refreshItemSignal = this._refreshItem.connect('activate', () => void this._refresh({ manual: true }));
        this._menuSignals.push({ 
            item: this._refreshItem, 
            signalId: refreshItemSignal,
        });
        this._indicator.menu.addMenuItem(this._refreshItem);

        this._preferencesItem = new PopupMenu.PopupMenuItem('Settings');
        const preferencesItemSignal = this._preferencesItem.connect(
            'activate',
            () => this.openPreferences(),
        );
        this._menuSignals.push({ item: this._preferencesItem, signalId: preferencesItemSignal });
        this._indicator.menu.addMenuItem(this._preferencesItem);
    }
}
