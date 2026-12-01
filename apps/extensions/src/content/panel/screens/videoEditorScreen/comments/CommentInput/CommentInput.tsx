import { FC, KeyboardEvent, useRef, useState, useEffect } from 'react';
import * as styles from './CommentInput.module.scss';
import { IComment } from '../CommentElement/CommentElement';
import { useTranslation } from 'react-i18next';

interface ICommentInputProps {
  comment: IComment;
  // Resolves once the save is done: the editor closes on a saved edit and stays open otherwise.
  handleSave: (comment: IComment, newCommentValue: string) => Promise<void>;
  handleCancel: (commentId: string) => void;
}

const CommentInput: FC<ICommentInputProps> = ({
  comment,
  handleSave,
  handleCancel,
}) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  // Set while a save is in flight, so a second Enter or click does not send it again.
  const saving = useRef(false);
  const initialValue = useRef(comment.content);
  const [inputValue, setInputValue] = useState(comment.content);
  // The one rule for Save and Enter: the unchanged text and an empty text send no request. The
  // unchanged text is not an edit (the API ignores it too, so the comment keeps its edited flag),
  // and an empty edit is not a comment.
  const canSave = inputValue !== '' && inputValue !== initialValue.current;

  useEffect(() => {
    ref.current?.focus();
  }, []);

  const save = async (value: string) => {
    if (saving.current) return;
    saving.current = true;

    try {
      await handleSave(comment, value);
    } finally {
      // A saved edit closes the editor. If it is still open, the edit was refused or the
      // request failed: let the user save again.
      saving.current = false;
    }
  };

  // The Enter that confirms an input method candidate (Chinese, Japanese, Korean) is not a save.
  // Safari ends the composition before that keydown, so there isComposing is false and only
  // keyCode 229 ("processed by the input method") shows it.
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!canSave) return;
    void save(inputValue);
  };

  return (
    <div className={styles.commentEdit}>
      <input
        ref={ref}
        type="text"
        value={inputValue}
        onChange={(e) => setInputValue(e.target.value)}
        onKeyDown={handleKeyDown}
      />

      <div className={styles.commentEditButtons}>
        <button onClick={() => handleCancel(comment.id)}>
          {t('common.cancel')}
        </button>
        <button
          className={styles.saveButton}
          disabled={!canSave}
          onClick={() => void save(inputValue)}
        >
          {t('common.save')}
        </button>
      </div>
    </div>
  );
};

export default CommentInput;
