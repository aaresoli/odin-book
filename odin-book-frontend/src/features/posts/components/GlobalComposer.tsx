import { useNavigate } from "react-router-dom";
import { Modal } from "../../../components/ui/Modal";
import { useComposer } from "../context/ComposerContext";
import PostComposer from "./PostComposer";

const GlobalComposer = () => {
  const { isOpen, close, quotedPost, parentId } = useComposer();
  const navigate = useNavigate();

  return (
    <Modal
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={parentId ? "Reply" : "New post"}
      maxWidth="max-w-xl"
    >
      <div className="mt-3">
        <PostComposer
          parentId={parentId}
          quotedPost={quotedPost}
          showAvatar
          containerClassName="flex gap-3"
          onQuotedPostClear={() => close()}
          onSuccess={() => {
            close();
            if (!parentId) navigate("/home");
          }}
        />
      </div>
    </Modal>
  );
};

export default GlobalComposer;
