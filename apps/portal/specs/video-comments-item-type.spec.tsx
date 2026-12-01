import React from 'react';
import { createRoot, Root } from 'react-dom/client';

// The comment box under a single image and a single video is the same component. The API only
// accepts a comment on an item that exists in the owner's collection of that type, so the image
// page must read and post comments as an image, not as a video.

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('app/services/helpers/toastMessages', () => ({
  errorMessage: jest.fn(),
  infoMessage: jest.fn(),
}));
jest.mock('components/controls/AppButton2', () => ({
  __esModule: true,
  default: ({ onClick, children }: any) => (
    <button data-testid="add" onClick={onClick}>
      {children}
    </button>
  ),
}));
// A comment shows its text and an Edit button; while it is edited it shows the real edit input
// (CommentInput), which saves on Enter in its own field. The mock keeps what the box last gave
// each comment, so a test can also call the box's save handler directly.
const mockElementProps: Record<string, any> = {};
jest.mock(
  'components/pagesComponents/_videoEditorScreen/comments/CommentElement/CommentElement',
  () => {
    const CommentInput = jest.requireActual(
      'components/pagesComponents/_videoEditorScreen/comments/CommentInput/CommentInput',
    ).default;
    return {
      __esModule: true,
      default: (props: any) => {
        mockElementProps[props.comment.id] = props;
        const {
          comment,
          isEditing,
          handleSave,
          commentEditHandler,
          commentEditCancel,
        } = props;
        return isEditing ? (
          <CommentInput
            comment={comment}
            handleSave={handleSave}
            handleCancel={commentEditCancel}
          />
        ) : (
          <p>
            {comment.content}
            <button
              data-testid={`edit-${comment.id}`}
              onClick={() => commentEditHandler(comment.id, comment.content)}
            >
              edit
            </button>
          </p>
        );
      },
    };
  },
);
jest.mock('app/services/api/imageandvideo', () => ({
  getUpdatedComments: jest.fn(),
  addComment: jest.fn(),
  updateComment: jest.fn(),
  deleteComment: jest.fn(),
}));

import { errorMessage } from 'app/services/helpers/toastMessages';
import {
  addComment,
  getUpdatedComments,
  updateComment,
} from 'app/services/api/imageandvideo';
import VideoComments from '../components/pagesComponents/_videoEditorScreen/comments/VideoComments/VideoComments';

// React 18.3 exports `act`; the pinned type definitions do not declare it yet.
const act: (callback: () => void | Promise<void>) => Promise<void> = (
  React as any
).act;

const mockGetUpdatedComments = getUpdatedComments as jest.Mock;
const mockAddComment = addComment as jest.Mock;
const mockUpdateComment = updateComment as jest.Mock;
const mockErrorMessage = errorMessage as jest.Mock;

let container: HTMLDivElement;
let root: Root;

const render = (props: Record<string, unknown> = {}) =>
  act(async () => {
    root.render(
      <VideoComments userId="u1" itemOwnerId="u1" itemId="i1" {...props} />,
    );
  });

const typeInto = (input: HTMLInputElement, text: string) =>
  act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    setValue?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

const commentBox = () => container.querySelector('input') as HTMLInputElement;

const pressEnter = (target: Element, init: KeyboardEventInit = {}) =>
  act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });

const typeAndPost = async (text: string) => {
  await typeInto(commentBox(), text);
  await act(async () => {
    (container.querySelector('[data-testid="add"]') as HTMLElement).click();
  });
};

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetUpdatedComments.mockResolvedValue({ comments: [] });
  mockAddComment.mockResolvedValue({ data: { id: 'c1', content: 'hi' } });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('comment box item type', () => {
  it('reads and posts the comments of an image as an image', async () => {
    await render({ itemType: 'image' });
    await typeAndPost('hi');

    expect(mockGetUpdatedComments).toHaveBeenCalledWith(
      'image',
      'i1',
      false,
      'u1',
    );
    expect(mockAddComment).toHaveBeenCalledWith(
      'image',
      'u1',
      'i1',
      'hi',
      false,
    );
  });

  // Workspace items have no comment storage: the box is not shown and asks the API for nothing.
  it('shows no comment box and requests nothing for a workspace item', async () => {
    await render({ itemType: 'image', isWorkspace: true });

    expect(container.querySelector('input')).toBeNull();
    expect(container.textContent).toBe('');
    expect(mockGetUpdatedComments).not.toHaveBeenCalled();
    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it('does not post a comment made only of spaces', async () => {
    await render();
    await typeAndPost('   ');

    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it('posts the comment without the spaces around it', async () => {
    await render();
    await typeAndPost('  hi  ');

    expect(mockAddComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'hi',
      false,
    );
  });

  // A post the API refuses must not eat the draft, and must not claim the user is logged out.
  it('gives the draft back and shows the API reason when the post is refused', async () => {
    mockAddComment.mockResolvedValue({
      data: null,
      message: 'Comment cannot be longer than 2000 characters.',
    });
    await render();
    await typeAndPost('a long thought');

    expect((container.querySelector('input') as HTMLInputElement).value).toBe(
      'a long thought',
    );
    expect(mockErrorMessage).toHaveBeenCalledWith(
      'Comment cannot be longer than 2000 characters.',
    );
    expect(mockErrorMessage).not.toHaveBeenCalledWith('toasts.loginToComment');
  });

  it('falls back to a generic message when the refusal has no reason', async () => {
    mockAddComment.mockResolvedValue({ data: null });
    await render();
    await typeAndPost('hello');

    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
  });

  it('gives the draft back and re-enables posting when the request rejects', async () => {
    mockAddComment.mockRejectedValueOnce(new Error('Network Error'));
    await render();
    await typeAndPost('hello again');

    expect((container.querySelector('input') as HTMLInputElement).value).toBe(
      'hello again',
    );
    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');

    // Posting works again without remounting, and is not retried automatically.
    expect(mockAddComment).toHaveBeenCalledTimes(1);
    await act(async () => {
      (container.querySelector('[data-testid="add"]') as HTMLElement).click();
    });
    expect(mockAddComment).toHaveBeenCalledTimes(2);
  });

  it('clears the draft after a successful post', async () => {
    await render();
    await typeAndPost('hi');

    expect((container.querySelector('input') as HTMLInputElement).value).toBe(
      '',
    );
  });

  it('keeps treating the item as a video by default', async () => {
    await render();
    await typeAndPost('hi');

    expect(mockGetUpdatedComments).toHaveBeenCalledWith(
      'video',
      'i1',
      false,
      'u1',
    );
    expect(mockAddComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'hi',
      false,
    );
  });
});

// Enter posts the draft only from the comment box itself. The box used to listen for Enter on the
// whole page, so Enter in a comment's edit field (or any other field) also posted the draft, and
// so did the Enter an input method uses to confirm a candidate.
describe('Enter and the comment draft', () => {
  it('saves an edited comment on Enter without posting the draft', async () => {
    mockGetUpdatedComments.mockResolvedValue({
      comments: [{ id: 'c0', content: 'old', isOwn: true }],
    });
    mockUpdateComment.mockResolvedValue({ data: { content: 'old, edited' } });
    await render();
    await typeInto(commentBox(), 'a draft');

    await act(async () => {
      (
        container.querySelector('[data-testid="edit-c0"]') as HTMLElement
      ).click();
    });
    const editInput = container.querySelectorAll('input')[1];
    await typeInto(editInput, 'old, edited');
    await pressEnter(editInput);

    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
    expect(mockAddComment).not.toHaveBeenCalled();
    expect(commentBox().value).toBe('a draft');
  });

  it('does not post the draft on Enter in another field of the page', async () => {
    const otherField = document.createElement('input');
    document.body.appendChild(otherField);
    await render();
    await typeInto(commentBox(), 'a draft');

    await pressEnter(otherField);
    otherField.remove();

    expect(mockAddComment).not.toHaveBeenCalled();
    expect(commentBox().value).toBe('a draft');
  });

  it('posts the draft once on Enter in the comment box', async () => {
    await render();
    await typeInto(commentBox(), 'hi');

    await pressEnter(commentBox());

    expect(mockAddComment).toHaveBeenCalledTimes(1);
    expect(mockAddComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'hi',
      false,
    );
  });

  it('does not post on the Enter that confirms an input method candidate', async () => {
    await render();
    await typeInto(commentBox(), 'nihao');

    await pressEnter(commentBox(), { isComposing: true });

    expect(mockAddComment).not.toHaveBeenCalled();
    expect(commentBox().value).toBe('nihao');

    // Once the text is confirmed, Enter posts it.
    await pressEnter(commentBox());
    expect(mockAddComment).toHaveBeenCalledTimes(1);
  });

  it('does not post on the Safari keydown that confirms a candidate (keyCode 229)', async () => {
    await render();
    await typeInto(commentBox(), 'nihao');

    // Safari ends the composition first, so this keydown is not composing; keyCode 229 marks it.
    await pressEnter(commentBox(), { keyCode: 229 });

    expect(mockAddComment).not.toHaveBeenCalled();
    expect(commentBox().value).toBe('nihao');

    await pressEnter(commentBox(), { keyCode: 13 });
    expect(mockAddComment).toHaveBeenCalledTimes(1);
  });
});

// The edit field of a comment saves on Enter in that field. The Enter that confirms an input
// method candidate is not a save, and an edit that is not saved (refused by the API, a failed
// request, an empty field) keeps the editor open, says why, and lets the user save again.
describe('editing a comment', () => {
  // Answers queued with mockResolvedValueOnce must not reach the next test.
  beforeEach(() => mockUpdateComment.mockReset());

  const editField = () => container.querySelectorAll('input')[1];

  const openEditor = async () => {
    mockGetUpdatedComments.mockResolvedValue({
      comments: [{ id: 'c0', content: 'old', isOwn: true }],
    });
    await render();
    await act(async () => {
      (
        container.querySelector('[data-testid="edit-c0"]') as HTMLElement
      ).click();
    });
    return editField();
  };

  const clickSave = () =>
    act(async () => {
      const save = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === 'common.save',
      ) as HTMLButtonElement;
      save.click();
    });

  it('does not save on the Enter that confirms an input method candidate', async () => {
    mockUpdateComment.mockResolvedValue({ data: { content: 'nihao' } });
    const input = await openEditor();
    await typeInto(input, 'nihao');

    await pressEnter(input, { isComposing: true });

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(editField()).toBe(input);

    // Once the text is confirmed, Enter saves it.
    await pressEnter(input);
    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
    expect(mockUpdateComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'c0',
      'nihao',
      false,
    );
  });

  it('does not save on the Safari keydown that confirms a candidate (keyCode 229)', async () => {
    mockUpdateComment.mockResolvedValue({ data: { content: 'nihao' } });
    const input = await openEditor();
    await typeInto(input, 'nihao');

    await pressEnter(input, { keyCode: 229 });

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(editField()).toBe(input);

    await pressEnter(input, { keyCode: 13 });
    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
  });

  it('shows the reason of a refused edit and sends one request on a retry', async () => {
    mockUpdateComment
      .mockResolvedValueOnce({
        data: null,
        message: 'Comment cannot be longer than 2000 characters.',
      })
      .mockResolvedValueOnce({ data: { content: 'shorter' } });
    const input = await openEditor();
    await typeInto(input, 'a long thought');

    await pressEnter(input);

    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
    expect(mockErrorMessage).toHaveBeenCalledWith(
      'Comment cannot be longer than 2000 characters.',
    );
    expect(editField()).toBe(input);

    await typeInto(input, 'shorter');
    await pressEnter(input);

    expect(mockUpdateComment).toHaveBeenCalledTimes(2);
    expect(mockUpdateComment).toHaveBeenLastCalledWith(
      'video',
      'u1',
      'i1',
      'c0',
      'shorter',
      false,
    );
    // The saved edit closes the editor.
    expect(editField()).toBeUndefined();
    expect(container.textContent).toContain('shorter');
  });

  it('falls back to a generic message when the refusal has no reason', async () => {
    mockUpdateComment.mockResolvedValue({ data: null });
    const input = await openEditor();
    await typeInto(input, 'edited');

    await clickSave();

    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
    expect(editField()).toBe(input);
  });

  it('shows a generic message and lets Save retry when the request rejects', async () => {
    mockUpdateComment
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({ data: { content: 'edited' } });
    const input = await openEditor();
    await typeInto(input, 'edited');

    await clickSave();

    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
    expect(editField()).toBe(input);

    await clickSave();

    expect(mockUpdateComment).toHaveBeenCalledTimes(2);
    expect(editField()).toBeUndefined();
  });

  it('saves with Save after Enter in an empty field', async () => {
    mockUpdateComment.mockResolvedValue({ data: { content: 'new text' } });
    const input = await openEditor();
    await typeInto(input, '');

    await pressEnter(input);

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(editField()).toBe(input);

    await typeInto(input, 'new text');
    await clickSave();

    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
    expect(editField()).toBeUndefined();
  });

  // The unchanged text is not an edit, so no request is sent for it. The API ignores an unchanged
  // edit too and keeps the edited flag; the client check skips the request. Save was disabled for
  // the unchanged text; Enter was not. The mock answers the later save of the changed text.
  it('does not save on Enter when the text is unchanged, and saves the edited text', async () => {
    mockUpdateComment.mockResolvedValue({
      data: { content: 'old, edited', isEdited: true },
    });
    const input = await openEditor();

    await pressEnter(input);

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(editField()).toBe(input);

    await typeInto(input, 'old, edited');
    await pressEnter(input);

    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
    expect(mockUpdateComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'c0',
      'old, edited',
      false,
    );
    expect(editField()).toBeUndefined();
    expect(container.textContent).toContain('old, edited');
  });

  // The mock answers with isEdited: true only so that a request sent by mistake would show as an
  // edited comment and fail this test.
  it('closes the editor without a request when the save gets the unchanged text', async () => {
    mockUpdateComment.mockResolvedValue({
      data: { content: 'old', isEdited: true },
    });
    await openEditor();

    await act(async () => {
      const { comment, handleSave } = mockElementProps.c0;
      await handleSave(comment, 'old');
    });

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(editField()).toBeUndefined();
    expect(mockElementProps.c0.comment.isEdited).not.toBe(true);
  });

  it('sends one request when Enter is pressed again while a save is in flight', async () => {
    let finish: (value: unknown) => void = () => undefined;
    mockUpdateComment.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const input = await openEditor();
    await typeInto(input, 'edited');

    await pressEnter(input);
    await pressEnter(input);
    await clickSave();

    expect(mockUpdateComment).toHaveBeenCalledTimes(1);

    await act(async () => finish({ data: { content: 'edited' } }));
    expect(editField()).toBeUndefined();
  });
});
