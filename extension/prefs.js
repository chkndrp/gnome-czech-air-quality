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

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { getBundledIcon } from './src/icons.js';


export default class AirQualityPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        /***************************
        ******* General page *******
        ***************************/

        const settings = this.getSettings();
        const iconDir = this.dir.get_child('icons').get_path();
        const iconTheme = Gtk.IconTheme.get_for_display(window.get_display());

        iconTheme.add_search_path(iconDir);
        window.connect('close-request', () => {
            const paths = iconTheme.get_search_path();
            const index = paths.lastIndexOf(iconDir);

            if (index !== -1) {
                paths.splice(index, 1);
                iconTheme.set_search_path(paths);
            }

            return false;
        });

        const locationPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'wind-symbolic',
        });
        const locationGroup = new Adw.PreferencesGroup({
            title: 'Location',
        });


        const automaticLocationRow = new Adw.SwitchRow({
            title: 'Determine location automatically',
            subtitle: 'Requires GeoClue, and enabled system Location Services',
        });
        automaticLocationRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'find-location-symbolic', this.metadata.name),
        }));
        settings.bind(
            'automatic-location',
            automaticLocationRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT,
        );


        const cityRow = new Adw.EntryRow({
            title: 'City or town',
        });
        cityRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'find-location-symbolic', this.metadata.name),
        }));
        settings.bind(
            'automatic-location',
            cityRow,
            'sensitive',
            Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN,
        );


        const regionRow = new Adw.EntryRow({
            title: 'Region filter (optional, also valid in geoclue mode)',
        });
        regionRow.add_prefix(new Gtk.Image({
            icon_name: 'mark-location-symbolic',
        }));
        settings.bind(
            'city-name',
            cityRow,
            'text',
            Gio.SettingsBindFlags.NO_SENSITIVITY,
        );
        settings.bind(
            'region-filter',
            regionRow,
            'text',
            Gio.SettingsBindFlags.NO_SENSITIVITY,
        );

        locationGroup.add(automaticLocationRow);
        locationGroup.add(cityRow);
        locationGroup.add(regionRow);
        locationPage.add(locationGroup);


        const dataGroup = new Adw.PreferencesGroup({
            title: 'Data',
        });

        const autoLoadRow = new Adw.SwitchRow({
            title: 'Refresh data automatically',
            subtitle: 'Load on startup and refresh at the selected interval',
        });
        autoLoadRow.add_prefix(new Gtk.Image({ 
            gicon: getBundledIcon(this.dir, 'media-playback-start-symbolic', this.metadata.name),
        }));
        settings.bind(
            'auto-load',
            autoLoadRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT,
        );


        const refreshRow = new Adw.SpinRow({
            title: 'Refresh interval',
            subtitle: 'Minutes between automatic updates',
            adjustment: new Gtk.Adjustment({
                lower: 5,
                upper: 120,
                step_increment: 5,
                page_increment: 15,
            }),
        });
        refreshRow.add_prefix(new Gtk.Image({ 
            gicon: getBundledIcon(this.dir, 'view-refresh-symbolic', this.metadata.name),
        }));
        settings.bind(
            'auto-load',
            refreshRow,
            'sensitive',
            Gio.SettingsBindFlags.GET,
        );
        settings.bind(
            'refresh-interval-minutes',
            refreshRow,
            'value',
            Gio.SettingsBindFlags.NO_SENSITIVITY,
        );


        const stationLimitRow = new Adw.SpinRow({
            title: 'Nearby stations',
            subtitle: 'Maximum stations used to fill missing pollutants',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 20,
                step_increment: 1,
                page_increment: 5,
            }),
        });
        stationLimitRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'network-server-symbolic', this.metadata.name),
        }));
        settings.bind(
            'neighbor-station-limit',
            stationLimitRow,
            'value',
            Gio.SettingsBindFlags.DEFAULT,
        );


        const requestTimeoutRow = new Adw.SpinRow({
            title: 'CHMI request timeout',
            subtitle: 'Maximum wait in seconds for each data file',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 120,
                step_increment: 1,
                page_increment: 5,
            }),
        });
        requestTimeoutRow.add_prefix(new Gtk.Image({ 
            gicon: getBundledIcon(this.dir, 'network-server-symbolic', this.metadata.name),
        }));
        settings.bind(
            'request-timeout-seconds',
            requestTimeoutRow,
            'value',
            Gio.SettingsBindFlags.DEFAULT,
        );


        const nominatimTimeoutRow = new Adw.SpinRow({
            title: 'Nominatim request timeout',
            subtitle: 'Maximum wait in seconds for manual city lookup',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 120,
                step_increment: 1,
                page_increment: 5,
            }),
        });
        nominatimTimeoutRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'network-server-symbolic', this.metadata.name),
        }));
        settings.bind(
            'automatic-location',
            nominatimTimeoutRow,
            'sensitive',
            Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN,
        );
        settings.bind(
            'nominatim-timeout-seconds',
            nominatimTimeoutRow,
            'value',
            Gio.SettingsBindFlags.NO_SENSITIVITY,
        );


        const cachingRow = new Adw.SwitchRow({
            title: 'Disable data caching',
            subtitle: 'Always download fresh CHMI data and do not use cache',
        });
        cachingRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'document-save-symbolic', this.metadata.name),
        }));
        settings.bind(
            'disable-caching',
            cachingRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT,
        );

        dataGroup.add(autoLoadRow);
        dataGroup.add(refreshRow);
        dataGroup.add(stationLimitRow);
        dataGroup.add(requestTimeoutRow);
        dataGroup.add(nominatimTimeoutRow);
        dataGroup.add(cachingRow);
        locationPage.add(dataGroup);

        /***************************
        ******* Display page *******
        ***************************/

        const displayPage = new Adw.PreferencesPage({
            title: 'Display',
            icon_name: 'display-symbolic',
        });
        const displayGroup = new Adw.PreferencesGroup({
            title: 'Panel and popup',
        });


        const iconStyles = ['adwaita', 'legacy'];
        const iconStyleRow = new Adw.ComboRow({
            title: 'Panel icon style',
            subtitle: 'Choose bundled Adwaita or legacy icons',
            model: Gtk.StringList.new(['Adwaita', 'Legacy']),
            selected: iconStyles.indexOf(settings.get_string('icon-style')),
        });
        iconStyleRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'cleaning-brush-symbolic', this.metadata.name),
        }));
        iconStyleRow.connect('notify::selected', () => {
            settings.set_string('icon-style', 
                iconStyles[iconStyleRow.selected],
            );
        });


        const iconStyleSignal = settings.connect('changed::icon-style', () => {
            iconStyleRow.selected = iconStyles.indexOf(
                settings.get_string('icon-style'),
            );
        });
        window.connect('close-request', () => {
            settings.disconnect(iconStyleSignal);
            return false;
        });


        const panelIndexRow = new Adw.SwitchRow({
            title: 'Show EAQI number in panel',
            subtitle: 'When off, show the air quality translation instead',
        });
        panelIndexRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'info-outline-symbolic', this.metadata.name),
        }));
        settings.bind(
            'show-panel-index',
            panelIndexRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT,
        );


        const pollutantRow = new Adw.SwitchRow({
            title: 'Show pollutant readings',
            subtitle: 'For more detailed overview',
        });
        pollutantRow.add_prefix(new Gtk.Image({
            gicon: getBundledIcon(this.dir, 'info-outline-symbolic', this.metadata.name),
        }));
        settings.bind(
            'show-pollutants',
            pollutantRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT,
        );

        displayGroup.add(iconStyleRow);
        displayGroup.add(panelIndexRow);
        displayGroup.add(pollutantRow);
        displayPage.add(displayGroup);

        window.add(locationPage);
        window.add(displayPage);
    }
}
