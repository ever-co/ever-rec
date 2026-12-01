/**
 * Moving a personal video into a workspace copies the thumbnail of each chapter and signs the
 * copy. A thumbnail that fails to copy or to sign must blank that chapter only: the links of the
 * other chapters stay with their own chapters.
 */
import {
  FakeStorageFile,
  InMemoryFirebaseApp,
} from '../../../../test/support/in-memory-firebase';
import { WorkspaceFilesService } from './files.service';

let mockFirebase: InMemoryFirebaseApp;

jest.mock('firebase-admin', () => ({
  ...jest.requireActual('firebase-admin'),
  database: () => mockFirebase.database(),
  storage: () => mockFirebase.storage(),
}));

// Image resizing is not under test; this keeps the native module from loading.
jest.mock('sharp', () => ({ __esModule: true, default: jest.fn() }));

describe('WorkspaceFilesService.copyChapters', () => {
  let service: WorkspaceFilesService;

  const chapters = [
    { id: 'c1', refName: 'c1.jpg' },
    { id: 'c2', refName: 'c2.jpg' },
    { id: 'c3', refName: 'c3.jpg' },
  ];
  const copiedUrl = (refName: string) =>
    `https://storage.example.test/${encodeURIComponent(
      `workspaces/ws-1/videosThumbnails/new-video/${refName}`,
    )}`;

  const copyChapters = (): Promise<Record<string, any>> =>
    (service as any).copyChapters('uid-1', 'ws-1', 'video-1', 'new-video', [
      ...chapters,
    ]);

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockFirebase = new InMemoryFirebaseApp();
    service = new WorkspaceFilesService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { emit: jest.fn() } as any,
      {} as any,
    );
    for (const { refName } of chapters) {
      mockFirebase.bucket.objects.set(
        `users/uid-1/videosThumbnails/video-1/${refName}`,
        Buffer.from(refName),
      );
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('gives every chapter its own link', async () => {
    const result = await copyChapters();

    expect(result.c1.thumbnailURL).toBe(copiedUrl('c1.jpg'));
    expect(result.c2.thumbnailURL).toBe(copiedUrl('c2.jpg'));
    expect(result.c3.thumbnailURL).toBe(copiedUrl('c3.jpg'));
  });

  it('blanks only the middle chapter when its signing fails', async () => {
    const sign = FakeStorageFile.prototype.getSignedUrl;
    jest
      .spyOn(FakeStorageFile.prototype, 'getSignedUrl')
      .mockImplementation(function (this: FakeStorageFile) {
        if (this.name.endsWith('/c2.jpg')) {
          return Promise.reject(new Error('signing failed'));
        }
        return sign.call(this);
      } as any);

    const result = await copyChapters();

    expect(result.c1.thumbnailURL).toBe(copiedUrl('c1.jpg'));
    expect(result.c2.thumbnailURL).toBeUndefined();
    expect(result.c3.thumbnailURL).toBe(copiedUrl('c3.jpg'));
  });

  it('blanks only the middle chapter when its copy fails', async () => {
    mockFirebase.bucket.objects.delete(
      'users/uid-1/videosThumbnails/video-1/c2.jpg',
    );

    const result = await copyChapters();

    expect(result.c1.thumbnailURL).toBe(copiedUrl('c1.jpg'));
    expect(result.c2.thumbnailURL).toBeUndefined();
    expect(result.c3.thumbnailURL).toBe(copiedUrl('c3.jpg'));
  });
});
