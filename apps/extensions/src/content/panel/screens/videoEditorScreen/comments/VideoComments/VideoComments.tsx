import {
  useState,
  useCallback,
  useEffect,
  FC,
  useRef,
  KeyboardEvent,
} from 'react';
import * as styles from './VideoComments.module.scss';
import CommentElement, { IComment } from '../CommentElement/CommentElement';
import {
  addComment,
  deleteComment,
  getUpdatedComments,
  updateComment,
} from '@/app/services/api/imageandvideo';
import {
  errorMessage,
  infoMessage,
} from '@/app/services/helpers/toastMessages';
import { ResStatusEnum } from '@/app/interfaces/IDataResponse';
import AppButton2 from '@/content/components/controls/AppButton2/AppButton2';
import { useTranslation } from 'react-i18next';
import { ItemType } from '@/app/interfaces/ItemTypes';

interface IProps {
  userId: string;
  itemOwnerId: string;
  itemId: string;
  itemType?: ItemType;
  // Comments are stored under a user's own item; workspace items have no comment storage, so
  // the box is not shown (and nothing is requested) for them.
  isWorkspace?: boolean;
}

const VideoCommentsBox: FC<Omit<IProps, 'isWorkspace'>> = ({
  userId,
  itemOwnerId,
  itemId,
  itemType = 'video',
}) => {
  const { t } = useTranslation();
  const [showNotification, setShowNotification] = useState(true);
  const [comments, setComments] = useState<IComment[] | null>(null);
  const [editComments, setEditComments] = useState<
    { id: string; content: string }[]
  >([]);
  const [userComment, setUserComment] = useState('');
  const [addCommentDisabled, setAddCommentDisabled] = useState(false);

  const getComments = useCallback(async () => {
    if (!itemId || !itemOwnerId) return;

    const response = await getUpdatedComments(
      itemType,
      itemId,
      false,
      itemOwnerId,
    );
    setComments(response.comments);
    return response.comments;
  }, [itemId, itemOwnerId, itemType]);

  useEffect(() => {
    getComments();
  }, [getComments]);

  useEffect(() => {
    if (showNotification) return;
    const timeout = setTimeout(() => setShowNotification(true), 3000);
    return () => clearTimeout(timeout);
  }, [showNotification]);

  const addCommentHandler = async () => {
    // A comment of only spaces is not a comment: the API refuses it, so do not send it.
    const content = userComment.trim();
    if (!itemId || !content) return;
    if (!userId) {
      showNotification && infoMessage(t('toasts.loginToComment'));
      setShowNotification(false);
      return;
    }

    setUserComment('');
    setAddCommentDisabled(true);

    // Give the draft back (unless a new one was started meanwhile) so a refused or failed post
    // does not cost the user what they typed. The user is logged in here, so the reason is not
    // a missing login.
    const restoreDraft = () => setUserComment((current) => current || content);

    try {
      const response = await addComment(
        itemType,
        itemOwnerId,
        itemId,
        content,
        false,
      );

      if (!response?.data) {
        restoreDraft();
        return errorMessage(response?.message || t('toasts.thereProblem'));
      }

      // Functional update: the list may have changed while the request was in flight.
      setComments((prev) => [response.data, ...(prev || [])]);
    } catch {
      // A network error or an HTTP rejection. No automatic retry: the server may have stored it.
      restoreDraft();
      errorMessage(t('toasts.thereProblem'));
    } finally {
      setAddCommentDisabled(false);
    }
  };

  // Enter posts only from the comment box itself, so Enter in another field on the screen (such
  // as the edit box of a posted comment) does not post this draft. The Enter that ends an input
  // method composition picks the text; it does not post.
  const commentKeyDownHandler = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    if (addCommentDisabled) return;
    addCommentHandler();
  };

  const commentEditHandler = (commentId: string, commentContent: string) => {
    const newEditComment = { id: commentId, content: commentContent };
    setEditComments([...editComments, newEditComment]);
  };

  const commentEditCancel = (commentId: string) => {
    setEditComments((prevEditComments) => {
      const newEditComments = prevEditComments.filter(
        (editComment) => editComment.id !== commentId,
      );

      return newEditComments;
    });
  };

  // The editor stays open unless the edit is saved, so the user can change the text and try again.
  const handleSave = async (comment: IComment, newCommentValue: string) => {
    if (!newCommentValue) return;
    // The unchanged text is not an edit, so no request is sent. The API ignores an unchanged edit
    // too, so the comment keeps its edited flag either way: this check only skips the request.
    if (newCommentValue === comment.content) {
      commentEditCancel(comment.id);
      return;
    }

    try {
      const response = await updateComment(
        itemType,
        itemOwnerId,
        itemId,
        comment.id,
        newCommentValue,
        false,
      );

      // The API refuses an edit of only spaces or over 2000 characters with no data and a reason.
      if (!response?.data) {
        errorMessage(response?.message || t('toasts.thereProblem'));
        return;
      }

      const updatedComment: IComment = { ...comment, ...response.data };

      setComments((prevComments) => {
        if (!prevComments) return null;

        const newComments = prevComments.map((comment) =>
          comment.id === updatedComment.id ? updatedComment : comment,
        );

        return newComments;
      });

      commentEditCancel(comment.id);
    } catch {
      // A network error or an HTTP rejection. No automatic retry: the server may have stored it.
      errorMessage(t('toasts.thereProblem'));
    }
  };

  const deleteCommentHandler = async (commentId: string) => {
    if (!userId || !itemId || !commentId || !itemOwnerId) return;

    const response = await deleteComment(
      itemType,
      itemOwnerId,
      itemId,
      commentId,
      false,
    );

    if (response.status === ResStatusEnum.error)
      return console.log(response.message);

    if (!comments) return;
    const newComments = comments.filter((comment) => comment.id !== commentId);
    setComments(newComments);
  };

  const commentsLength = comments ? comments.length : 0;
  return (
    <div className={styles.comments}>
      <h3>
        {commentsLength} {t('common.comments')}
      </h3>

      <div className={styles.inputWrapper}>
        <input
          type="text"
          value={userComment}
          placeholder={t('page.video.commentsSection.placeholder')}
          onChange={(e) => setUserComment(e.target.value)}
          onKeyDown={commentKeyDownHandler}
        />

        <AppButton2 onClick={addCommentHandler} disabled={addCommentDisabled}>
          {t('common.comment')}
        </AppButton2>
      </div>

      {comments &&
        comments.map((comment) => {
          const isEditing = editComments.some(
            (editComment) => editComment.id === comment.id,
          );

          return (
            <CommentElement
              key={comment.id}
              comment={comment}
              isEditing={isEditing}
              handleSave={handleSave}
              deleteCommentHandler={deleteCommentHandler}
              commentEditHandler={commentEditHandler}
              commentEditCancel={commentEditCancel}
            />
          );
        })}
    </div>
  );
};

const VideoComments: FC<IProps> = ({ isWorkspace, ...props }) =>
  isWorkspace ? null : <VideoCommentsBox {...props} />;

export default VideoComments;
