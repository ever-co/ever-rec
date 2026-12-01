import { describe, expect, it } from '@jest/globals';
// common.ts calls chrome.runtime.getURL when it loads; src/test/setup.ts stubs it.
import { splitFilename } from '../common';

// Every upload checks the extension against a lower-case list, so IMG_0001.JPG or an iPhone clip.MOV
// was refused as "This file type is not supported.". The name is sent as the item title, and the
// parts were joined with commas: "Screenshot 2024-05-01 at 10.22.33.png" became "...10,22,33".
describe('splitFilename', () => {
  it('returns an upper-case extension in lower case', () => {
    expect(splitFilename('IMG_0001.JPG')).toEqual({
      name: 'IMG_0001',
      ext: 'jpg',
    });
    expect(splitFilename('clip.MOV')).toEqual({ name: 'clip', ext: 'mov' });
  });

  it('keeps the dots in the name', () => {
    expect(splitFilename('a.b.c.png')).toEqual({ name: 'a.b.c', ext: 'png' });
    expect(splitFilename('Screenshot 2024-05-01 at 10.22.33.png')).toEqual({
      name: 'Screenshot 2024-05-01 at 10.22.33',
      ext: 'png',
    });
  });

  it('returns the whole name and no extension for a name without a dot', () => {
    expect(splitFilename('noext')).toEqual({ name: 'noext', ext: '' });
  });
});
