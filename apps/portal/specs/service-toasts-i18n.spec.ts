/**
 * The toasts the services show (a file type the upload refuses, a 403 from the API, ...) go
 * through i18next, so a reader who set the portal to German reads them in German, not in English.
 */
import i18n from 'i18next';
import 'i18n/config';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import api from 'app/services/api/api';
import {
  getFilesImageAPI,
  getFoldersImageAPI,
  getImageFavFoldersAPI,
  updateImageAPI,
  uploadFileImageAPI,
} from 'app/services/api/image';
import { uploadVideoAPI } from 'app/services/api/video';
import {
  errorMessage,
  successMessage,
  updateMessage,
} from 'app/services/helpers/toastMessages';
import { updateImage, uploadFile } from 'app/services/screenshots';
import store from 'app/store/panel';
import PanelAC from 'app/store/panel/actions/PanelAC';
import IEditorImage from 'app/interfaces/IEditorImage';
import { uploadVideo, uploadVideoFile } from 'app/services/videos';
import {
  uploadWorkspaceImageFile,
  uploadWorkspaceVideoFile,
} from 'app/services/workspace';

jest.mock('app/services/helpers/toastMessages', () => ({
  clearToasts: jest.fn(),
  errorMessage: jest.fn(),
  infoMessage: jest.fn(),
  successMessage: jest.fn(),
  loadingMessage: jest.fn(),
  updateMessage: jest.fn(),
}));
jest.mock('app/services/api/video', () => ({
  ...jest.requireActual('app/services/api/video'),
  uploadVideoAPI: jest.fn(),
}));
// The image routes; an upload then reloads the (empty) folder.
jest.mock('app/services/api/image');
// The 401 branch of the API client signs out; not reached here.
jest.mock('app/services/auth', () => ({ signOut: jest.fn() }));
// Not used here; its PNG decoder needs TextEncoder, which jsdom does not have.
jest.mock('jspdf', () => ({ __esModule: true, default: class {} }));

/** A request the API answers with `status`, without a network. */
const requestAnswered = (status: number) =>
  api.get('/api/v1/items', {
    adapter: () =>
      Promise.reject(
        Object.assign(new Error(`Request failed with status code ${status}`), {
          response: { status, data: {}, headers: {} },
        }),
      ),
  });

describe('service toasts in the reader language', () => {
  const germanFileType = de.extras.fileTypeNotSupported;

  beforeAll(async () => {
    await i18n.changeLanguage('de');
  });

  afterAll(async () => {
    await i18n.changeLanguage('en');
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('the German locale has its own text for these toasts', () => {
    expect(germanFileType).not.toBe(en.extras.fileTypeNotSupported);
    expect(de.hooks.toasts.insufficientPermissions).not.toBe(
      en.hooks.toasts.insufficientPermissions,
    );
  });

  it('uploadVideoFile refuses a .avi in German', async () => {
    await uploadVideoFile(false, new File([], 'clip.avi'), null);

    expect(errorMessage).toHaveBeenCalledTimes(1);
    expect(errorMessage).toHaveBeenCalledWith(germanFileType);
  });

  it('uploadWorkspaceVideoFile and uploadWorkspaceImageFile refuse a file type in German', async () => {
    await expect(
      uploadWorkspaceVideoFile(false, new File([], 'clip.avi'), 'ws1'),
    ).resolves.toBeNull();
    await expect(
      uploadWorkspaceImageFile(false, new File([], 'shot.bmp'), 'ws1'),
    ).resolves.toBeNull();

    expect(errorMessage).toHaveBeenNthCalledWith(1, germanFileType);
    expect(errorMessage).toHaveBeenNthCalledWith(2, germanFileType);
  });

  it('uploadFile refuses a file type in German, and names the file in a multiple upload', async () => {
    await uploadFile(false, new File([], 'shot.bmp'), null);
    await uploadFile(false, new File([], 'shot.bmp'), null, true);

    expect(errorMessage).toHaveBeenNthCalledWith(1, germanFileType);
    expect(errorMessage).toHaveBeenNthCalledWith(
      2,
      `${germanFileType} shot.bmp`,
    );
    expect(successMessage).not.toHaveBeenCalled();
  });

  it('uploadFile reports an upload in German, naming each file of a multiple upload', async () => {
    (uploadFileImageAPI as jest.Mock).mockResolvedValue({ id: 'img1' });
    (getFilesImageAPI as jest.Mock).mockResolvedValue([]);
    (getFoldersImageAPI as jest.Mock).mockResolvedValue({
      status: 'success',
      data: [],
    });
    (getImageFavFoldersAPI as jest.Mock).mockResolvedValue({
      status: 'success',
      data: [],
    });

    await uploadFile(false, new File([], 'holiday-photo.png'), null, true);
    await uploadFile(false, new File([], 'shot.png'), null, true);
    await uploadFile(false, new File([], 'shot.png'), null);

    const named = (name: string) =>
      de.hooks.toasts.fileLoadedNamed.replace('{{name}}', name);
    expect(successMessage).toHaveBeenNthCalledWith(1, named('holiday-ph...'));
    expect(successMessage).toHaveBeenNthCalledWith(2, named('shot'));
    expect(successMessage).toHaveBeenNthCalledWith(
      3,
      de.hooks.toasts.fileLoaded,
    );
  });

  it('uploadVideo reports the upload, or its failure, in German', async () => {
    (uploadVideoAPI as jest.Mock).mockResolvedValueOnce({ id: 'vid1' });
    await uploadVideo(new Blob([]), 'Clip', '00:05');
    (uploadVideoAPI as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    await uploadVideo(new Blob([]), 'Clip', '00:05');

    expect(updateMessage).toHaveBeenNthCalledWith(
      1,
      undefined,
      de.toasts.videoUploadedSuccess,
      'success',
    );
    expect(updateMessage).toHaveBeenNthCalledWith(
      2,
      undefined,
      de.hooks.toasts.videoUploadFailed,
      'error',
    );
  });

  it('updateImage reports a save, an emailed image, or a failed save in German', async () => {
    const image = {
      dbData: { id: 'img1', refName: 'img1.png' },
      sharedLink: 'link1',
    } as unknown as IEditorImage;

    (updateImageAPI as jest.Mock).mockResolvedValueOnce('https://img/1.png');
    await updateImage(image, new Blob([]));

    store.dispatch(
      PanelAC.setEmailImage({
        emailImage: true,
        emailImageLink: null,
        itemPublicLink: null,
      }),
    );
    (updateImageAPI as jest.Mock).mockResolvedValueOnce('https://img/1.png');
    await updateImage(image, new Blob([]));

    (updateImageAPI as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    await updateImage(image, new Blob([]));
    log.mockRestore();

    expect(updateMessage).toHaveBeenNthCalledWith(
      1,
      undefined,
      de.hooks.toasts.imageSaved,
      'success',
    );
    expect(updateMessage).toHaveBeenNthCalledWith(
      2,
      undefined,
      de.toasts.emailSent,
      'success',
    );
    expect(updateMessage).toHaveBeenNthCalledWith(
      3,
      undefined,
      de.hooks.toasts.imageSaveError,
      'error',
    );
  });

  it('the API client shows a 403 in German', async () => {
    await expect(requestAnswered(403)).rejects.toMatchObject({
      response: { status: 403 },
    });

    expect(errorMessage).toHaveBeenCalledTimes(1);
    expect(errorMessage).toHaveBeenCalledWith(
      de.hooks.toasts.insufficientPermissions,
    );
  });

  it('the API client shows no toast for another error', async () => {
    await expect(requestAnswered(404)).rejects.toMatchObject({
      response: { status: 404 },
    });

    expect(errorMessage).not.toHaveBeenCalled();
  });
});
