# Third-party notices

Tabivore offers colour schemes as a choice of theme in the settings. The colour values of these schemes
come from the open-source projects below; they are used under the licences quoted here. Only colour
values are used, no code of these projects is included. The list of schemes is in `src/lib/palettes.ts`;
the same credits are shown in the extension under Settings, Credits. Nothing in this file is part of the
extension package (it is not in `public/`).

The names Nord, Tokyo Night, Catppuccin, Solarized and Gruvbox belong to their respective authors.
Some colours were moved slightly to meet the contrast requirements of this extension (WCAG 4.5:1);
each such change is marked in `src/lib/palettes.ts`.

## Nord

Used for: Nord, Nord Light

Source: <https://github.com/nordtheme/nord (https://www.nordtheme.com)>
Licence: MIT

```
Copyright (c) 2016-present Sven Greb <development@svengreb.de> (https://www.svengreb.de)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The Nord project is published by Arctic Ice Studio (now the Nord organisation); the licence file names the copyright holder as shown above.

## Tokyo Night

Used for: Tokyo Night, Tokyo Night Storm, Tokyo Night Light

Source: <https://github.com/enkia/tokyo-night-vscode-theme (LICENSE.txt)>
Licence: MIT

```
Copyright (c) 2018-present Enkia

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Catppuccin

Used for: Catppuccin Latte, Frappé, Macchiato, Mocha

Source: <https://github.com/catppuccin/palette (palette.json; LICENSE)>
Licence: MIT

```
Copyright (c) 2021 Catppuccin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Solarized

Used for: Solarized Dark, Solarized Light

Source: <https://github.com/altercation/solarized (https://ethanschoonover.com/solarized/)>
Licence: MIT

```
Copyright (c) 2011 Ethan Schoonover

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Gruvbox

Used for: Gruvbox Dark, Gruvbox Light (medium contrast)

Source: <https://github.com/morhetz/gruvbox> (`colors/gruvbox.vim`)
Author: morhetz (Pavel Pertsev, as named in the project's `package.json`)
Licence: MIT. The project's `package.json` says `"license": "MIT"` and its README says "MIT/X11".

The repository has no LICENSE file, so there is no copyright line or year to reproduce; none is invented
here. The standard MIT permission text applies to this work as the author declares it; the colour values
are credited to the author above.

## Nunito Sans

Used for: the typeface of the extension's pages (new tab page, settings, welcome page).

Source: <https://github.com/Fonthausen/NunitoSans>
Licence: SIL Open Font License, Version 1.1 (<https://openfontlicense.org>, <https://scripts.sil.org/OFL>)

```
Copyright 2016 The Nunito Sans Project Authors (https://github.com/Fonthausen/NunitoSans)
```

Unlike the colour schemes above, the font files are part of the extension package: they are copied from
`public/fonts/` (the Latin, Latin Extended, Cyrillic and Cyrillic Extended subsets of the variable font, as
`.woff2`) into the build and loaded from the extension itself, with no network request. The full text of the
licence is `public/fonts/OFL.txt`; it is copied into the build next to the font files (`fonts/OFL.txt`), so it
travels with every copy of the font. The font is not sold by itself.
