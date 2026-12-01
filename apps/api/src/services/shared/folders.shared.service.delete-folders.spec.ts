/**
 * Deleting a personal image or video folder (DELETE /api/v1/image/folders and
 * DELETE /api/v1/video/folders) also deletes its subfolders and moves every item inside them to the
 * Trash, as the portal tells the user. Items in other folders and at the root are not written.
 */
import { FoldersSharedService } from './folders.shared.service';
import { createFakeRealtimeDb } from './fake-realtime-db';
import { ItemType } from '../../interfaces/_types';

const mockDb = createFakeRealtimeDb();
// Set by a test: the update of the item list fails.
let mockFailItemUpdate = false;
jest.mock('firebase-admin', () => ({
  database: (...args: any[]) => {
    const db = (mockDb.admin.database as any)(...args);
    return {
      ref: (path: string) => {
        // Like the real database: a path with ".", "#", "$", "[" or "]" throws.
        if (/[.#$[\]]/.test(path)) {
          throw new Error(`invalid path = "${path}"`);
        }
        const ref = db.ref(path);
        if (mockFailItemUpdate && /\/(screenshots|videos)$/.test(path)) {
          return {
            ...ref,
            update: async () => {
              throw new Error('write failed');
            },
          };
        }
        return ref;
      },
    };
  },
}));

const uid = 'uid-owner';

const folder = (
  name: string,
  parentId: string | false,
  nestLevel: number,
  children?: string[],
) => ({
  name,
  parentId,
  nestLevel,
  rootFolderId: parentId === false ? false : 'A',
  created: '2026-12-01T00:00:00.000Z',
  updated: '2026-12-01T00:00:00.000Z',
  items: 1,
  color: '#fff',
  ...(children ? { children } : {}),
});

const item = (id: string, parentId: string | false) => ({
  id,
  uid,
  title: `title ${id}`,
  refName: `${id}.file`,
  parentId,
  trash: false,
  likes: [{ uid: 'uid-other', timestamp: 1 }],
  views: 3,
});

describe.each<[ItemType, string, string]>([
  ['image', 'folders', 'screenshots'],
  ['video', 'videoFolders', 'videos'],
])(
  'FoldersSharedService.deleteImageVideoFolders (%s)',
  (itemType, foldersKey, filesKey) => {
    let service: FoldersSharedService;

    const files = () => mockDb.data.users[uid][filesKey];
    const folders = () => mockDb.data.users[uid][foldersKey];

    beforeEach(() => {
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
      service = new FoldersSharedService();
      mockFailItemUpdate = false;
      mockDb.writes = [];
      mockDb.staleReads = {};
      // Folder A holds subfolder A1; folder B is another root folder.
      mockDb.data = {
        users: {
          [uid]: {
            [foldersKey]: {
              A: folder('A', false, 0, ['A1']),
              A1: folder('A1', 'A', 1),
              B: folder('B', false, 0),
            },
            [filesKey]: {
              inA: item('inA', 'A'),
              inA1: item('inA1', 'A1'),
              inB: item('inB', 'B'),
              atRoot: item('atRoot', false),
            },
          },
        },
      };
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('moves the items of the folder and of its subfolder to the Trash', async () => {
      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      expect(files().inA).toEqual({
        ...item('inA', 'A'),
        parentId: false,
        trash: true,
      });
      expect(files().inA1).toEqual({
        ...item('inA1', 'A1'),
        parentId: false,
        trash: true,
      });
    });

    it('leaves the items in another folder and at the root as they were', async () => {
      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      expect(files().inB).toEqual(item('inB', 'B'));
      expect(files().atRoot).toEqual(item('atRoot', false));
    });

    it('deletes the folder and its subfolder and keeps the other folder', async () => {
      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      expect(Object.keys(folders()).sort()).toEqual(['B']);
    });

    it('writes only the two fields of each moved item, not the whole item list', async () => {
      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      const fileWrites = mockDb.writes
        .filter((path) => path.startsWith(`users/${uid}/${filesKey}`))
        .sort();
      expect(fileWrites).toEqual(
        [
          `users/${uid}/${filesKey}/inA/parentId`,
          `users/${uid}/${filesKey}/inA/trash`,
          `users/${uid}/${filesKey}/inA1/parentId`,
          `users/${uid}/${filesKey}/inA1/trash`,
        ].sort(),
      );
    });

    it('deleting only the subfolder moves only its items to the Trash', async () => {
      await service.deleteImageVideoFolders(uid, 'A1', itemType, true);

      expect(files().inA1).toEqual({
        ...item('inA1', 'A1'),
        parentId: false,
        trash: true,
      });
      expect(files().inA).toEqual(item('inA', 'A'));
      expect(files().inB).toEqual(item('inB', 'B'));
      expect(files().atRoot).toEqual(item('atRoot', false));
      expect(Object.keys(folders()).sort()).toEqual(['A', 'B']);
      expect(folders().A.children ?? []).toEqual([]);
    });

    it('keeps the subfolder ids of the other folders, so deleting one later moves its subfolder items', async () => {
      folders().B.children = ['B1'];
      folders().B1 = folder('B1', 'B', 1);
      files().inB1 = item('inB1', 'B1');

      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      expect(folders().B.children).toEqual(['B1']);

      await service.deleteImageVideoFolders(uid, 'B', itemType, true);

      expect(files().inB1).toEqual({
        ...item('inB1', 'B1'),
        parentId: false,
        trash: true,
      });
      expect(Object.keys(folders() ?? {})).toEqual([]);
    });

    it('a folder whose children an earlier delete stored as folder objects: its subfolder items go to the Trash', async () => {
      folders().B.children = [{ ...folder('B1', 'B', 1), id: 'B1' }];
      folders().B1 = folder('B1', 'B', 1);
      files().inB1 = item('inB1', 'B1');

      await service.deleteImageVideoFolders(uid, 'B', itemType, true);

      expect(files().inB1).toEqual({
        ...item('inB1', 'B1'),
        parentId: false,
        trash: true,
      });
      expect(Object.keys(folders()).sort()).toEqual(['A', 'A1']);
    });

    it('deleting a subfolder whose parent stores its children as folder objects leaves only ids, without the deleted one', async () => {
      folders().B.children = [
        { ...folder('B1', 'B', 1), id: 'B1' },
        { ...folder('B2', 'B', 1), id: 'B2' },
      ];
      folders().B1 = folder('B1', 'B', 1);
      folders().B2 = folder('B2', 'B', 1);

      await service.deleteImageVideoFolders(uid, 'B1', itemType, true);

      expect(folders().B.children).toEqual(['B2']);
      expect(Object.keys(folders()).sort()).toEqual(['A', 'A1', 'B', 'B2']);
    });

    it('a user with no items can delete a folder', async () => {
      delete mockDb.data.users[uid][filesKey];

      await service.deleteImageVideoFolders(uid, 'A', itemType, true);

      expect(Object.keys(folders()).sort()).toEqual(['B']);
      expect(
        mockDb.writes.some((path) =>
          path.startsWith(`users/${uid}/${filesKey}`),
        ),
      ).toBe(false);
    });

    it('when the item write fails, the folders stay, so a new delete can move the items', async () => {
      mockFailItemUpdate = true;

      const result = await service.deleteImageVideoFolders(
        uid,
        'A',
        itemType,
        true,
      );

      expect(result).toMatchObject({
        message: 'Error while trying to delete folders',
      });
      expect(Object.keys(folders()).sort()).toEqual(['A', 'A1', 'B']);
      expect(files().inA).toEqual(item('inA', 'A'));
    });
  },
);
