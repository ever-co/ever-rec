import { act } from 'react-dom/test-utils';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render } from '@/test/render';
import { IComment } from '../../CommentElement/CommentElement';
import CommentInput from '../CommentInput';

// The edit field of a comment saves on Enter in that field. The Enter that confirms an input
// method candidate (Chinese, Japanese, Korean) is not a save, and an edit that was not saved
// (refused by the API, a failed request, an empty field) leaves the editor open and must let
// the user save again: Save and Enter used to do nothing until Cancel.

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const comment: IComment = {
  id: 'c0',
  content: 'old',
  timestamp: 0,
  isOwn: true,
  isEdited: false,
};

const handleSave =
  jest.fn<(comment: IComment, newCommentValue: string) => Promise<void>>();
const handleCancel = jest.fn<(commentId: string) => void>();

const mount = () => {
  const container = render(
    <CommentInput
      comment={comment}
      handleSave={handleSave}
      handleCancel={handleCancel}
    />,
  );
  return {
    input: container.querySelector('input') as HTMLInputElement,
    save: Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'common.save',
    ) as HTMLButtonElement,
  };
};

const typeInto = (input: HTMLInputElement, text: string) =>
  act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    setValue?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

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

const click = (button: HTMLButtonElement) =>
  act(async () => {
    button.click();
  });

beforeEach(() => {
  handleSave.mockReset();
  handleSave.mockResolvedValue(undefined);
  handleCancel.mockReset();
});

describe('CommentInput', () => {
  it('focuses the edit field when it opens', () => {
    const { input } = mount();

    expect(document.activeElement).toBe(input);
  });

  it('saves the edited text on Enter', async () => {
    const { input } = mount();
    await typeInto(input, 'edited');

    await pressEnter(input);

    expect(handleSave).toHaveBeenCalledTimes(1);
    expect(handleSave).toHaveBeenCalledWith(comment, 'edited');
  });

  it('does not save on the Enter that confirms an input method candidate', async () => {
    const { input } = mount();
    await typeInto(input, 'nihao');

    await pressEnter(input, { isComposing: true });

    expect(handleSave).not.toHaveBeenCalled();

    // Once the text is confirmed, Enter saves it.
    await pressEnter(input);
    expect(handleSave).toHaveBeenCalledTimes(1);
    expect(handleSave).toHaveBeenCalledWith(comment, 'nihao');
  });

  it('does not save on the Safari keydown that confirms a candidate (keyCode 229)', async () => {
    const { input } = mount();
    await typeInto(input, 'nihao');

    // Safari ends the composition first, so this keydown is not composing; keyCode 229 marks it.
    await pressEnter(input, { keyCode: 229 });

    expect(handleSave).not.toHaveBeenCalled();

    await pressEnter(input, { keyCode: 13 });
    expect(handleSave).toHaveBeenCalledTimes(1);
  });

  it('sends one request on a retry after a refused edit', async () => {
    // A refused edit resolves without closing the editor.
    const { input } = mount();
    await typeInto(input, 'a long thought');

    await pressEnter(input);
    expect(handleSave).toHaveBeenCalledTimes(1);

    await typeInto(input, 'shorter');
    await pressEnter(input);

    expect(handleSave).toHaveBeenCalledTimes(2);
    expect(handleSave).toHaveBeenLastCalledWith(comment, 'shorter');
  });

  it('lets Save retry after a refused edit', async () => {
    const { input, save } = mount();
    await typeInto(input, 'edited');

    await click(save);
    await click(save);

    expect(handleSave).toHaveBeenCalledTimes(2);
  });

  it('saves with Save after Enter in an empty field', async () => {
    const { input, save } = mount();
    await typeInto(input, '');
    // Save is disabled for an empty field, and so is Enter.
    await pressEnter(input);

    expect(handleSave).not.toHaveBeenCalled();

    await typeInto(input, 'new text');
    await click(save);

    expect(handleSave).toHaveBeenCalledTimes(1);
    expect(handleSave).toHaveBeenCalledWith(comment, 'new text');
  });

  // The unchanged text is not an edit, so no request is sent for it. The API ignores an unchanged
  // edit too and keeps the edited flag; the client check skips the request. Save was disabled for
  // the unchanged text; Enter was not.
  it('does not save on Enter when the text is unchanged', async () => {
    const { input, save } = mount();

    await pressEnter(input);

    expect(handleSave).not.toHaveBeenCalled();

    // Typed back to the saved text: still no change, for Enter as for Save.
    await typeInto(input, 'edited');
    await typeInto(input, 'old');
    await pressEnter(input);

    expect(handleSave).not.toHaveBeenCalled();
    expect(save.disabled).toBe(true);
  });

  it('sends one request when Enter is pressed again while a save is in flight', async () => {
    let finish: () => void = () => undefined;
    handleSave.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const { input, save } = mount();
    await typeInto(input, 'edited');

    await pressEnter(input);
    await pressEnter(input);
    await click(save);

    expect(handleSave).toHaveBeenCalledTimes(1);

    await act(async () => finish());
  });
});
