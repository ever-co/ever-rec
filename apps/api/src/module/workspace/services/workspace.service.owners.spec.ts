/**
 * The items of a workspace carry their owner. An owner who is no longer a member of the workspace
 * is looked up on its own; when one such lookup fails, only that item loses its owner and the
 * others keep their own.
 */
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InMemoryFirebaseApp } from '../../../../test/support/in-memory-firebase';
import { WorkspacesService } from './workspace.service';

let mockFirebase: InMemoryFirebaseApp;

jest.mock('firebase-admin', () => ({
  ...jest.requireActual('firebase-admin'),
  database: () => mockFirebase.database(),
  storage: () => mockFirebase.storage(),
}));

// Image resizing is not under test; this keeps the native module from loading.
jest.mock('sharp', () => ({ __esModule: true, default: jest.fn() }));

describe('WorkspacesService.getSingleWorkspace item owners outside the workspace', () => {
  let service: WorkspacesService;

  const shortUser = (id: string) => ({
    id,
    email: `${id}@example.test`,
    displayName: id,
    photoURL: '',
  });

  const getShortUserData = jest.fn(async (id: string) => shortUser(id));

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockFirebase = new InMemoryFirebaseApp();
    getShortUserData.mockClear();
    getShortUserData.mockImplementation(async (id: string) => shortUser(id));

    const workspaceVal = {
      id: 'ws-1',
      admin: 'uid-admin',
      members: [{ id: 'uid-admin' }],
      screenshots: {
        s1: { id: 's1', uid: 'uid-1', parentId: false },
        s2: { id: 's2', uid: 'uid-2', parentId: false },
        s3: { id: 's3', uid: 'uid-3', parentId: false },
      },
      videos: {
        v1: { id: 'v1', uid: 'uid-1', parentId: false },
        v2: { id: 'v2', uid: 'uid-2', parentId: false },
        v3: { id: 'v3', uid: 'uid-3', parentId: false },
      },
    };
    const utilities = {
      getWorkspaceById: async () => ({
        workspaceVal,
        db: mockFirebase.database(),
      }),
      getShortUserData,
      parseWorkspaceItems: async (workspace: any) => workspace,
    };
    service = new WorkspacesService(
      utilities as any,
      {} as any,
      new EventEmitter2(),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const ownersOf = (items: any[]) =>
    Object.fromEntries(items.map((item) => [item.id, item.user?.id]));

  it('gives every item its own owner', async () => {
    const result = await service.getSingleWorkspace('uid-admin', 'ws-1', false);

    expect(ownersOf(result.data!.screenshots)).toEqual({
      s1: 'uid-1',
      s2: 'uid-2',
      s3: 'uid-3',
    });
  });

  it('blanks only the item whose owner lookup fails', async () => {
    getShortUserData.mockImplementation(async (id: string) => {
      if (id === 'uid-2') throw new Error('lookup failed');
      return shortUser(id);
    });

    const result = await service.getSingleWorkspace('uid-admin', 'ws-1', false);

    expect(result.data).toBeTruthy();
    expect(ownersOf(result.data!.screenshots)).toEqual({
      s1: 'uid-1',
      s2: undefined,
      s3: 'uid-3',
    });
    expect(ownersOf(result.data!.videos)).toEqual({
      v1: 'uid-1',
      v2: undefined,
      v3: 'uid-3',
    });
  });

  it('leaves an owner without a record without one, and keeps the others', async () => {
    getShortUserData.mockImplementation(async (id: string) =>
      id === 'uid-2' ? (null as any) : shortUser(id),
    );

    const result = await service.getSingleWorkspace('uid-admin', 'ws-1', false);

    expect(ownersOf(result.data!.screenshots)).toEqual({
      s1: 'uid-1',
      s2: undefined,
      s3: 'uid-3',
    });
  });
});
