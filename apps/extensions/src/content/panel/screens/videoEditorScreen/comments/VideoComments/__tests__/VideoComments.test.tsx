import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent } from '@testing-library/dom';
import { act } from 'react-dom/test-utils';
import { render } from '@/test/render';
import {
  addComment,
  getUpdatedComments,
  updateComment,
} from '@/app/services/api/imageandvideo';
import { errorMessage } from '@/app/services/helpers/toastMessages';
import type { IComment } from '../../CommentElement/CommentElement';
import VideoComments from '../VideoComments';

// The extension's comment box (under a video, an image and a workspace image) cleared the draft
// before it posted it. A post the API refused (over 2000 characters, an item that is gone) lost
// the draft and told the signed-in user to log in. A request that failed outright (no network,
// a 500) lost it too and left the Comment button dead until the panel was reloaded. A draft of
// only spaces was sent, and Enter in any field on the screen posted the draft.

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/app/services/helpers/toastMessages', () => ({
  errorMessage: jest.fn(),
  infoMessage: jest.fn(),
}));
jest.mock('@/app/services/api/imageandvideo', () => ({
  getUpdatedComments: jest.fn(),
  addComment: jest.fn(),
  updateComment: jest.fn(),
  deleteComment: jest.fn(),
}));
// The posted comments are not under test. The mock keeps what the box last gave each comment
// (whether its editor is open, and the save and edit handlers) so a test can drive an edit.
interface IElementProps {
  comment: IComment;
  isEditing: boolean;
  handleSave: (comment: IComment, newCommentValue: string) => Promise<void>;
  commentEditHandler: (commentId: string, commentContent: string) => void;
}
const mockElementProps: Record<string, IElementProps> = {};
jest.mock('../../CommentElement/CommentElement', () => ({
  __esModule: true,
  default: (props: IElementProps) => {
    mockElementProps[props.comment.id] = props;
    return <p data-testid="comment">{props.comment.content}</p>;
  },
}));

const mockAddComment = addComment as unknown as jest.Mock<
  (...args: unknown[]) => Promise<unknown>
>;
const mockUpdateComment = updateComment as unknown as jest.Mock<
  (...args: unknown[]) => Promise<unknown>
>;
const mockGetUpdatedComments = getUpdatedComments as unknown as jest.Mock<
  (...args: unknown[]) => Promise<unknown>
>;
const mockErrorMessage = errorMessage as unknown as jest.Mock;

interface IDeferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}
const deferred = <T,>(): IDeferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const POSTED = {
  status: 'success',
  message: '',
  error: null,
  data: { id: 'c1', content: 'hi', timestamp: 0, isEdited: false },
};

// Lets pending requests settle and React apply what they set.
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });

const renderBox = async () => {
  const container = render(
    <div>
      <input data-testid="other" />
      <VideoComments userId="u1" itemOwnerId="u1" itemId="i1" />
    </div>,
  );
  await settle();
  return {
    container,
    other: container.querySelector('[data-testid="other"]') as HTMLInputElement,
    input: container.querySelector(
      'input[placeholder="page.video.commentsSection.placeholder"]',
    ) as HTMLInputElement,
    button: container.querySelector('button') as HTMLButtonElement,
  };
};

const type = (input: HTMLInputElement, value: string) =>
  fireEvent.change(input, { target: { value } });

describe('extension comment box', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUpdatedComments.mockResolvedValue({ comments: [] });
    mockAddComment.mockResolvedValue(POSTED);
  });

  it('posts the draft without the spaces around it and clears the box', async () => {
    const { container, input, button } = await renderBox();
    type(input, '  hi  ');
    fireEvent.click(button);
    await settle();

    expect(mockAddComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'hi',
      false,
    );
    expect(input.value).toBe('');
    expect(
      container.querySelector('[data-testid="comment"]'),
    ).toHaveTextContent('hi');
    expect(mockErrorMessage).not.toHaveBeenCalled();
  });

  it('does not send a draft of only spaces', async () => {
    const { input, button } = await renderBox();
    type(input, '   ');
    fireEvent.click(button);
    await settle();

    expect(mockAddComment).not.toHaveBeenCalled();
  });

  it('keeps the draft and shows the API reason when the post is refused', async () => {
    mockAddComment.mockResolvedValue({
      status: 'error',
      message: 'Comment cannot be longer than 2000 characters.',
      error: null,
      data: undefined,
    });
    const { input, button } = await renderBox();
    type(input, 'a long thought');
    fireEvent.click(button);
    await settle();

    expect(input.value).toBe('a long thought');
    expect(mockErrorMessage).toHaveBeenCalledWith(
      'Comment cannot be longer than 2000 characters.',
    );
    expect(mockErrorMessage).not.toHaveBeenCalledWith('toasts.loginToComment');
  });

  it('shows a generic message when the refusal gives no reason', async () => {
    mockAddComment.mockResolvedValue({
      status: 'error',
      message: '',
      error: null,
      data: undefined,
    });
    const { input, button } = await renderBox();
    type(input, 'hello');
    fireEvent.click(button);
    await settle();

    expect(input.value).toBe('hello');
    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
  });

  it('keeps the draft and re-enables posting when the request rejects', async () => {
    mockAddComment.mockRejectedValueOnce(new Error('Network Error'));
    const { input, button } = await renderBox();
    type(input, 'hello again');
    fireEvent.click(button);
    await settle();

    expect(input.value).toBe('hello again');
    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
    // Not retried on its own: the server may have stored it.
    expect(mockAddComment).toHaveBeenCalledTimes(1);

    // The Comment button works again without a reload.
    fireEvent.click(button);
    await settle();
    expect(mockAddComment).toHaveBeenCalledTimes(2);
    expect(mockAddComment).toHaveBeenLastCalledWith(
      'video',
      'u1',
      'i1',
      'hello again',
      false,
    );
  });

  it('does not overwrite a new draft typed while a failed post was in flight', async () => {
    const request = deferred<unknown>();
    mockAddComment.mockReturnValueOnce(request.promise);
    const { input, button } = await renderBox();
    type(input, 'first');
    fireEvent.click(button);
    type(input, 'second');
    await act(async () => {
      request.reject(new Error('Network Error'));
      await new Promise((done) => setTimeout(done, 0));
    });

    expect(input.value).toBe('second');
  });

  it('posts on Enter in the comment box', async () => {
    const { input } = await renderBox();
    type(input, 'hi');
    fireEvent.keyDown(input, { key: 'Enter' });
    await settle();

    expect(mockAddComment).toHaveBeenCalledTimes(1);
    expect(mockAddComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'hi',
      false,
    );
  });

  it('does not post the draft on Enter in another field on the screen', async () => {
    const { input, other } = await renderBox();
    type(input, 'not yet');
    fireEvent.keyDown(other, { key: 'Enter' });
    await settle();

    expect(mockAddComment).not.toHaveBeenCalled();
    expect(input.value).toBe('not yet');
  });

  it('does not post on the Enter that ends an input method composition', async () => {
    const { input } = await renderBox();
    type(input, 'こんにちは');
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    await settle();

    expect(mockAddComment).not.toHaveBeenCalled();
  });
});

// Saving an edit of one's own comment logged the API's refusal (an edit of only spaces, or over
// 2000 characters) to the console, so the user saw nothing happen. A request that failed outright
// (no network, a 500) rejected the save with nothing to catch it, and again said nothing.
describe('editing a comment', () => {
  const OWN_COMMENT = {
    id: 'c1',
    content: 'hi',
    timestamp: 0,
    isOwn: true,
    isEdited: false,
  };
  const REFUSED = {
    status: 'error',
    message: 'Comment cannot be empty.',
    error: null,
    data: null,
  };

  // What the box last gave the posted comment.
  const element = () => mockElementProps[OWN_COMMENT.id];

  const openEditor = async () => {
    const { container } = await renderBox();
    act(() => {
      element().commentEditHandler(OWN_COMMENT.id, OWN_COMMENT.content);
    });
    expect(element().isEditing).toBe(true);
    return container;
  };

  const save = (value: string) =>
    act(async () => {
      await element().handleSave(element().comment, value);
    });

  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockElementProps).forEach((id) => delete mockElementProps[id]);
    mockGetUpdatedComments.mockResolvedValue({ comments: [OWN_COMMENT] });
  });

  it('shows the API reason and leaves the editor open when the edit is refused', async () => {
    mockUpdateComment.mockResolvedValue(REFUSED);
    const container = await openEditor();
    await save('   ');

    expect(mockUpdateComment).toHaveBeenCalledWith(
      'video',
      'u1',
      'i1',
      'c1',
      '   ',
      false,
    );
    expect(mockErrorMessage).toHaveBeenCalledWith('Comment cannot be empty.');
    expect(element().isEditing).toBe(true);
    expect(
      container.querySelector('[data-testid="comment"]'),
    ).toHaveTextContent('hi');
  });

  it('shows a generic message when the refusal gives no reason', async () => {
    mockUpdateComment.mockResolvedValue({ ...REFUSED, message: '' });
    await openEditor();
    await save('a long thought');

    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
    expect(element().isEditing).toBe(true);
  });

  it('shows a generic message and does not reject when the request fails', async () => {
    mockUpdateComment.mockRejectedValueOnce(new Error('Network Error'));
    await openEditor();
    await act(async () => {
      await expect(
        element().handleSave(element().comment, 'offline edit'),
      ).resolves.toBeUndefined();
    });

    expect(mockErrorMessage).toHaveBeenCalledWith('toasts.thereProblem');
    expect(element().isEditing).toBe(true);
    // Not retried on its own.
    expect(mockUpdateComment).toHaveBeenCalledTimes(1);
  });

  // The unchanged text is not an edit, so no request is sent and the comment keeps its edited
  // flag (the API ignores an unchanged edit too). The mock answers with isEdited: true only so
  // that a request sent by mistake would show as an edited comment and fail this test.
  it('closes the editor without a request when the text is unchanged', async () => {
    mockUpdateComment.mockResolvedValue({
      status: 'success',
      message: 'Success!',
      error: null,
      data: { ...OWN_COMMENT, isEdited: true },
    });
    await openEditor();
    await save(OWN_COMMENT.content);

    expect(mockUpdateComment).not.toHaveBeenCalled();
    expect(element().isEditing).toBe(false);
    expect(element().comment.isEdited).toBe(false);
    expect(mockErrorMessage).not.toHaveBeenCalled();
  });

  it('sends the edit again when saved after a refusal, and updates the comment on success', async () => {
    mockUpdateComment.mockResolvedValueOnce(REFUSED).mockResolvedValueOnce({
      status: 'success',
      message: 'Success!',
      error: null,
      data: { id: 'c1', content: 'hello', timestamp: 0, isEdited: true },
    });
    const container = await openEditor();
    await save('   ');

    expect(mockErrorMessage).toHaveBeenCalledWith('Comment cannot be empty.');
    expect(element().isEditing).toBe(true);

    await save('hello');

    expect(mockUpdateComment).toHaveBeenCalledTimes(2);
    expect(mockUpdateComment).toHaveBeenLastCalledWith(
      'video',
      'u1',
      'i1',
      'c1',
      'hello',
      false,
    );
    expect(
      container.querySelector('[data-testid="comment"]'),
    ).toHaveTextContent('hello');
    expect(element().comment.isEdited).toBe(true);
    // The author and the viewer's ownership stay; the editor closes.
    expect(element().comment.isOwn).toBe(true);
    expect(element().isEditing).toBe(false);
    expect(mockErrorMessage).toHaveBeenCalledTimes(1);
  });
});
