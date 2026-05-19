import PostComposer, { type PostComposerProps } from "./PostComposer";

const CreatePost = (props: Omit<PostComposerProps, "containerClassName">) => (
  <PostComposer {...props} />
);

export default CreatePost;
