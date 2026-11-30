import React from 'react';
import { createRoot, Root } from 'react-dom/client';

// The comment box on a shared image link (pages/image/shared/[id].tsx) comes from
// useEnableComments, and the page shows No access when the hook calls `setPublicError`. The API
// refuses a comment write with HTTP 200 and `status: error` (too long, comment already deleted,
// ...). Only a share that is gone may swap the page for No access: any other refusal is a message,
// and the draft, the open box and the list stay. A write that succeeds answers with the one stored
// comment (or nothing, for a delete), not with the list, so the list is read again.

const mockRouter = { query: {}, replace: jest.fn(), push: jest.fn() };

jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('react-redux', () => ({ useDispatch: () => jest.fn() }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('app/services/helpers/toastMessages', () => ({
  errorMessage: jest.fn(),
  infoMessage: jest.fn(),
}));
jest.mock('antd', () => ({
  Tooltip: ({ children }: any) => children,
}));
jest.mock('../hooks/useCommentsEmoji', () => ({
  __esModule: true,
  default: () => ({ emojiContainer: <span /> }),
}));
jest.mock('components/shared/DeleteCommentModal', () => ({
  __esModule: true,
  default: ({ visible, commentId, onOk }: any) =>
    visible ? (
      <button data-testid="confirm-delete" onClick={() => onOk(commentId)}>
        confirm
      </button>
    ) : null,
}));
jest.mock('app/services/api/imageandvideo', () => ({
  getUpdatedComments: jest.fn(),
  addComment: jest.fn(),
  updateComment: jest.fn(),
  deleteComment: jest.fn(),
}));

import { errorMessage, infoMessage } from 'app/services/helpers/toastMessages';
import {
  addComment,
  deleteComment,
  getUpdatedComments,
  updateComment,
} from 'app/services/api/imageandvideo';
import useEnableComments from '../hooks/useEnableComments/useEnableComments';

// React 18.3 exports `act`; the pinned type definitions do not declare it yet.
const act: (callback: () => void | Promise<void>) => Promise<void> = (
  React as any
).act;

const mockAddComment = addComment as jest.Mock;
const mockUpdateComment = updateComment as jest.Mock;
const mockDeleteComment = deleteComment as jest.Mock;
const mockGetUpdatedComments = getUpdatedComments as jest.Mock;
const mockErrorMessage = errorMessage as jest.Mock;
const mockInfoMessage = infoMessage as jest.Mock;
const setPublicError = jest.fn();

const refusal = (message: string) => ({
  status: 'error',
  message,
  error: null,
  data: null,
});
const success = (data: unknown) => ({
  status: 'success',
  message: 'Success!',
  error: null,
  data,
});

const ownComment = {
  id: 'c1',
  content: 'first',
  timestamp: 'today',
  isOwn: true,
  user: {},
};

const SharedImageComments = ({ item }: { item: any }) => {
  const { commentsTemplate } = useEnableComments({
    user: { id: 'viewer' } as any,
    item,
    itemType: 'image',
    isPublic: true,
    setPublicError,
  });

  return commentsTemplate;
};

let container: HTMLDivElement;
let root: Root;

const render = () =>
  act(async () => {
    root.render(
      <SharedImageComments
        item={{
          dbData: {
            id: 'img1',
            uid: 'owner1',
            comments: [ownComment],
            commentsLength: 1,
          },
        }}
      />,
    );
  });

const findByText = (selector: string, text: string) =>
  Array.from(container.querySelectorAll<HTMLElement>(selector)).find(
    (element) => element.textContent === text,
  ) as HTMLElement;

const click = (element: HTMLElement) =>
  act(async () => {
    element.click();
  });

const textarea = () =>
  container.querySelector('textarea') as HTMLTextAreaElement;
const submitButton = () =>
  container.querySelector('form button') as HTMLButtonElement;

const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set?.call(textarea(), text);
    textarea().dispatchEvent(new Event('input', { bubbles: true }));
  });

const submit = () =>
  act(async () => {
    (container.querySelector('form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
  });

const post = async (text: string) => {
  await click(findByText('button', 'hooks.leaveYourComments'));
  await type(text);
  await submit();
};

const confirmDelete = async () => {
  await click(findByText('div', 'common.delete'));
  await click(
    container.querySelector('[data-testid="confirm-delete"]') as HTMLElement,
  );
};

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no scrolling; the hook scrolls to the latest comment.
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRouter.query = {};
  mockGetUpdatedComments.mockResolvedValue({
    comments: [ownComment],
    commentsLength: 1,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('shared image comments: posting', () => {
  it.each([
    'Comment cannot be longer than 2000 characters.',
    'Could not find user.',
  ])(
    'keeps the page, the draft and a usable button when the API refuses with "%s"',
    async (message) => {
      mockAddComment.mockResolvedValue(refusal(message));
      await render();
      await post('a long thought');

      expect(mockErrorMessage).toHaveBeenCalledWith(message);
      expect(setPublicError).not.toHaveBeenCalled();
      expect(textarea().value).toBe('a long thought');
      expect(submitButton().textContent).toBe('hooks.comment');

      // The box is not stuck on "Posting": the next submit is sent.
      await submit();
      expect(mockAddComment).toHaveBeenCalledTimes(2);
    },
  );

  it('keeps the page and the draft when the request fails', async () => {
    mockAddComment.mockRejectedValue(new Error('Network Error'));
    await render();
    await post('hello');

    expect(mockErrorMessage).toHaveBeenCalledWith('Network Error');
    expect(setPublicError).not.toHaveBeenCalled();
    expect(textarea().value).toBe('hello');
    expect(submitButton().textContent).toBe('hooks.comment');
  });

  it('shows No access when the API says the share is gone', async () => {
    mockAddComment.mockResolvedValue(refusal('Shared item not found.'));
    await render();
    await post('hello');

    expect(mockErrorMessage).toHaveBeenCalledWith('Shared item not found.');
    expect(setPublicError).toHaveBeenCalledWith(true);
  });

  it('clears the draft and reads the list again after a post', async () => {
    const newComment = { ...ownComment, id: 'c2', content: 'second' };
    // The API answers with the one comment it stored.
    mockAddComment.mockResolvedValue(success(newComment));
    await render();
    mockGetUpdatedComments.mockResolvedValue({
      comments: [ownComment, newComment],
      commentsLength: 2,
    });
    await post('second');

    expect(mockAddComment).toHaveBeenCalledWith(
      'image',
      'owner1',
      'img1',
      'second',
      true,
      10,
    );
    expect(mockGetUpdatedComments).toHaveBeenCalledWith(
      'image',
      'img1',
      true,
      'owner1',
      10,
    );
    expect(container.textContent).toContain('second');
    expect(textarea().value).toBe('');
    expect(mockErrorMessage).not.toHaveBeenCalled();
    expect(setPublicError).not.toHaveBeenCalled();
  });

  it('does not report a stored post as refused when only the list read fails', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockAddComment.mockResolvedValue(
      success({ ...ownComment, id: 'c2', content: 'second' }),
    );
    await render();
    mockGetUpdatedComments.mockRejectedValue(new Error('Network Error'));
    await post('second');

    expect(mockErrorMessage).not.toHaveBeenCalled();
    expect(setPublicError).not.toHaveBeenCalled();
    expect(textarea().value).toBe('');
    expect(submitButton().textContent).toBe('hooks.comment');
    expect(container.textContent).toContain('first');
    log.mockRestore();
  });

  it('reads the list again after an edit', async () => {
    const edited = { ...ownComment, content: 'first, edited', isEdited: true };
    mockUpdateComment.mockResolvedValue(success(edited));
    await render();
    mockGetUpdatedComments.mockResolvedValue({
      comments: [edited],
      commentsLength: 1,
    });
    await click(findByText('div', 'common.edit'));
    await type('first, edited');
    await submit();

    expect(mockInfoMessage).toHaveBeenCalledWith('hooks.commentEdited');
    expect(container.textContent).toContain('first, edited');
    expect(mockErrorMessage).not.toHaveBeenCalled();
    expect(setPublicError).not.toHaveBeenCalled();
  });
});

describe('shared image comments: deleting', () => {
  it('keeps the page and the list when the comment was already deleted', async () => {
    mockDeleteComment.mockResolvedValue(refusal('Comment does not exist.'));
    await render();
    await confirmDelete();

    expect(mockErrorMessage).toHaveBeenCalledWith('Comment does not exist.');
    expect(mockInfoMessage).not.toHaveBeenCalledWith(
      'hooks.toasts.commentDeleted',
    );
    expect(setPublicError).not.toHaveBeenCalled();
    expect(container.textContent).toContain('first');

    // The loader is cleared: the comment box still sends.
    mockAddComment.mockResolvedValue(refusal('Could not find user.'));
    await post('after the delete');
    expect(submitButton().textContent).toBe('hooks.comment');
    expect(mockAddComment).toHaveBeenCalledTimes(1);
  });

  it('shows No access when the API says the share is gone', async () => {
    mockDeleteComment.mockResolvedValue(refusal('Shared item not found.'));
    await render();
    await confirmDelete();

    expect(mockErrorMessage).toHaveBeenCalledWith('Shared item not found.');
    expect(setPublicError).toHaveBeenCalledWith(true);
  });

  it('reads the list again after a delete', async () => {
    // The API answers a delete with no data.
    mockDeleteComment.mockResolvedValue(success(null));
    await render();
    mockGetUpdatedComments.mockResolvedValue({
      comments: [],
      commentsLength: 0,
    });
    await confirmDelete();

    expect(mockInfoMessage).toHaveBeenCalledWith('hooks.toasts.commentDeleted');
    expect(container.textContent).toContain('hooks.noComments');
    expect(container.textContent).not.toContain('first');
    expect(mockErrorMessage).not.toHaveBeenCalled();
    expect(setPublicError).not.toHaveBeenCalled();
  });
});
