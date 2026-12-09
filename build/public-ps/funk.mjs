import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function loadFunk() {
    if (process.env.SDPPP_FUNK_WAV) return readFileSync(process.env.SDPPP_FUNK_WAV).toString('base64');
    const dir = mkdtempSync(join(tmpdir(), 'sdppp-funk-'));
    try {
        const wav = join(dir, 'Funk.wav');
        execFileSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI24', '/System/Library/Sounds/Funk.aiff', wav]);
        return readFileSync(wav).toString('base64');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
