import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { reportPost } from "../api/postsApi";

interface ReportVariables {
  postId: string;
  reason: string;
}

const useReportPostMutation = () =>
  useMutation({
    mutationFn: ({ postId, reason }: ReportVariables) => reportPost(postId, reason),
    onSuccess: () => toast.success("Report sent. Thanks for keeping things tidy."),
    onError: (error: Error) => toast.error(error.message || "Could not report"),
  });

export default useReportPostMutation;
