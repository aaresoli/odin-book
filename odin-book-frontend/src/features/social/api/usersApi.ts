import type {
  AuthUser,
  BlockStateResponse,
  FollowStateResponse,
  MuteStateResponse,
  ProfileUser,
  SuccessResponse,
  UpdateProfileInput,
  UploadSignResponse,
  UserListResponse,
  UsersResponse,
} from "@shared/types";
import { apiFetch } from "../../../shared/api/authenticatedFetch";

/**
 * Users & social graph endpoints (PLAN.md §3 "Users & notifications"). Every reader takes the
 * TanStack `signal` so cancelled queries cancel their request.
 */

type Signal = AbortSignal | undefined;

export const fetchProfile = (handle: string, signal?: Signal) =>
  apiFetch<ProfileUser>(`/api/user/${encodeURIComponent(handle)}`, { signal });

export const searchUsers = (query: string, limit = 10, signal?: Signal) =>
  apiFetch<UsersResponse>("/api/user/search", { query: { query, limit }, signal });

export const fetchSuggestedUsers = (limit = 5, signal?: Signal) =>
  apiFetch<UsersResponse>("/api/user/suggested", { query: { limit }, signal });

export type FollowListKind = "followers" | "following";

export const fetchFollowList = (handle: string, kind: FollowListKind, cursor: string | null, signal?: Signal) =>
  apiFetch<UserListResponse>(`/api/user/${encodeURIComponent(handle)}/${kind}`, {
    query: { cursor: cursor ?? undefined },
    signal,
  });

export type SafetyListKind = "muted" | "blocked";

export const fetchSafetyList = (kind: SafetyListKind, cursor: string | null, signal?: Signal) =>
  apiFetch<UserListResponse>(`/api/user/me/${kind}`, { query: { cursor: cursor ?? undefined }, signal });

export const fetchPostInteractors = (
  postId: string,
  kind: "likes" | "reposts",
  cursor: string | null,
  signal?: Signal,
) =>
  apiFetch<UserListResponse>(`/api/post/${postId}/${kind}/users`, {
    query: { cursor: cursor ?? undefined },
    signal,
  });

/** Idempotent: `PUT` follows, `DELETE` unfollows; resolves with the resulting state. */
export const setFollowing = (userId: string, following: boolean) =>
  apiFetch<FollowStateResponse>(`/api/user/${userId}/follow`, { method: following ? "PUT" : "DELETE" });

export const setMuting = (userId: string, muting: boolean) =>
  apiFetch<MuteStateResponse>(`/api/user/${userId}/mute`, { method: muting ? "PUT" : "DELETE" });

export const setBlocking = (userId: string, blocking: boolean) =>
  apiFetch<BlockStateResponse>(`/api/user/${userId}/block`, { method: blocking ? "PUT" : "DELETE" });

export const reportUser = (userId: string, reason?: string) =>
  apiFetch<SuccessResponse>(`/api/user/${userId}/report`, {
    method: "POST",
    body: reason ? { reason } : {},
  });

export const updateMe = (input: UpdateProfileInput) =>
  apiFetch<AuthUser>("/api/user/me", { method: "PATCH", body: input });

export type ProfileImagePurpose = "avatar" | "banner";

export const signProfileUpload = (purpose: ProfileImagePurpose) =>
  apiFetch<UploadSignResponse>("/api/uploads/sign", {
    method: "POST",
    body: { purpose, resourceType: "image" },
  });
