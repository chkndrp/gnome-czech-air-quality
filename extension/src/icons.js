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


export function getBundledIcon(extensionDir, name, extensionName = '') {
    const file = extensionDir.get_child('icons').get_child(`${name}.svg`);
    if (!file.query_exists(null)) {
        const prefix = extensionName ? `${extensionName}` : '';
        console.warn(`${prefix}: Bundled icon is missing: ${file.get_path()}`);
    }

    return Gio.FileIcon.new(file);
}