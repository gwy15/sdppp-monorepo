# Build the Photoshop 2.0.1 CCX from the public fork

Run from the root of the main branch with Python 3, Node 22.12+ and pnpm 10.
On macOS the build converts /System/Library/Sounds/Funk.aiff with afconvert.
On another build machine, set SDPPP_FUNK_WAV to a local WAV copy of the alert.

```sh
git submodule update --init packages/pptask release-repos/sd-ppp
python3 -B build/public-ps/prepare.py
pnpm --filter 'sdppp-photoshop...' install --frozen-lockfile --ignore-scripts
python3 -B build/public-ps/package.py ./sd-ppp-Funk-sRGB.ccx
```

Vite compiles the webview and pptask. The RunningHub Run button unlocks Web Audio.
The task executor plays Funk once after at least one downloaded image enters
the preview list. The WAV is embedded at build time and plays offline.

The public upstream omits the sdpppx-services implementation and the UXP host
entry. prepare.py retrieves the unchanged service implementation from the
checksum-verified release and connects its three pptask imports. The CCX also
retains the matching SDK, manifest and release configuration.

link-host.mjs compiles getPixelsData from the public get-image.ts source and
links it into the pinned UXP host. Photoshop supplies RGB pixels in sRGB at the
document's native bit depth. getImageBase64 also reads full-resolution
selection composites from the UXP image cache when no file bytes are present.
Run `node build/public-ps/test-reference.mjs path/to/sdppp/photoshop.js` against
the extracted package to verify cached and local images offline.

The private importImageImpl placement call is patched for color management. For a supported raster in a tagged non-sRGB destination,
Photoshop opens a temporary copy, interprets untagged RGB as sRGB and converts
to the destination profile before placing an embedded smart object.
