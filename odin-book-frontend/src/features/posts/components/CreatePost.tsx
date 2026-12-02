import { forwardRef } from "react";
import PostComposer, { type PostComposerHandle, type PostComposerProps } from "./PostComposer";

/** The inline composer at the top of Home and under a focal post. */
const CreatePost = forwardRef<PostComposerHandle, Omit<PostComposerProps, "variant" | "formId" | "onStatusChange">>(
  (props, ref) => <PostComposer ref={ref} variant="inline" {...props} />,
);
CreatePost.displayName = "CreatePost";

export default CreatePost;
