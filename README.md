# gnome-czech-air-quality
A gnome extension to show current czech air quality index on the top bar

## Features
- Automatic (using `geoclue`) and manual location detection (using [Nominatim](https://nominatim.org/))
- Periodic or manually triggered data refresh
- Combination of valid pollutant readings from up to 20 nearby stations (default is 10)

## Installation
- Visit the [releases page](https://github.com/chkndrp/gnome-czech-air-quality/releases/latest), and follow the instructions there. 

[![GitHub Releases](https://img.shields.io/github/downloads/chkndrp/gnome-czech-air-quality/total?style=flat&logo=github&labelColor=black&color=black)](https://github.com/chkndrp/gnome-czech-air-quality/releases)

## Requirements
- Gnome 49+ (earlier versions were not tested)
- Optionally, `geoclue` and location services enabled

## Building
I have included the `build.sh` script to compile the schema and create a ZIP
package at `build/`:

```shell
bash ./build.sh
```
```shell
# usage: build.sh [-h,--help] [-t,--test]
#
# Build the extension package. Use --test to install it and launch a
# GNOME Shell Wayland test session.
```

It also supports testing the extension with `-t`/`--test`, however it counts on
you using `Wayland`, and that `mutter-devkit` is installed

## Data Source
Data from CHMI (Czech Hydrometeorological Institute) OpenData portal is licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0), updated hourly.

- Metadata: https://opendata.chmi.cz/air_quality/now/metadata/metadata.json
- Measurements: https://opendata.chmi.cz/air_quality/now/data/airquality_1h_avg_CZ.csv

## Disclaimer
This project is not affiliated, associated or endorsed by CHMI (Czech Hydrometeorological Institute).

This project contains a mix of icons from the [GNOME](https://www.gnome.org/) and [Adwaita icon theme](https://gitlab.gnome.org/GNOME/adwaita-icon-theme) project (licensed under `CC-BY-SA-3.0-US` and `CC0-1.0-UNIVERSAL`. See `extension/icons/licenses`)
