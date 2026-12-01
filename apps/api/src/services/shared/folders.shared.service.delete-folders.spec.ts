/**
 * Deleting a personal image or video folder (DELETE /api/v1/image/folders and
 * DELETE /api/v1/video/folders) also deletes its subfolders and moves every item inside them to the
 * Trash, as the portal tells the user. Items in other folders and at the root are not written.
 */
import { FoldersSharedService } from './folders.shared.service';
import { createFakeRealtimeDb } from './fake-realtime-db';
import { ItemType } from '../../interfaces/_types';

const mockDb = createFakeRealtimeDb();
jest.mock('firebase-admin', () => ({
  database: (...args: any[]) => (mockDb.admin.database as any)(...args),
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
  },
);
