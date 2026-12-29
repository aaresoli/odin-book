import { afterEach, beforeEach, expect, it, vi } from "vitest";
import cloudinary from "../../src/config/cloudinary.js";
import { createTestUser, disableCloudinary, enableCloudinary, ownPublicId, prisma } from "../posts/support.js";

const argv = process.argv;
let destroy: ReturnType<typeof vi.spyOn>;
let disconnect: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  enableCloudinary();
  destroy = vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "ok" });
  // Each script ends by disconnecting; that marks it as finished, and the suite keeps its client.
  disconnect = vi.spyOn(prisma, "$disconnect").mockResolvedValue();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});
afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
  disableCloudinary();
});

const attach = (postId: string, urlPublicId: string) =>
  prisma.media.create({ data: { postId, url: "https://x", type: "IMAGE", urlPublicId } });

const destroyed = () => destroy.mock.calls.map((call: unknown[]) => call[0]).sort();

it("delete-all-posts destroys the owner's media, never another user's", async () => {
  const [owner, victim] = await Promise.all([createTestUser(), createTestUser()]);
  const own = ownPublicId(owner.id);
  const post = await prisma.post.create({ data: { authorId: owner.id, content: "bye" } });
  await attach(post.id, own);
  await attach(post.id, ownPublicId(victim.id));

  process.argv = ["node", "script", owner.handler];
  await import("../../scripts/delete-all-posts-from-user.js");
  await vi.waitFor(() => expect(disconnect).toHaveBeenCalled(), 10_000);

  expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).deletedAt).not.toBeNull();
  expect(destroyed()).toEqual([own]);
});

it("delete-user destroys only assets that belong to the author of each deleted post", async () => {
  const [owner, replier, victim] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  const own = ownPublicId(owner.id);
  const avatar = ownPublicId(owner.id, "avatar");
  const repliers = ownPublicId(replier.id);
  await prisma.user.update({
    where: { id: owner.id },
    data: { avatarPublicId: avatar, bannerPublicId: ownPublicId(victim.id, "banner") },
  });
  const post = await prisma.post.create({ data: { authorId: owner.id, content: "bye" } });
  const reply = await prisma.post.create({ data: { authorId: replier.id, content: "re", parentId: post.id } });
  await attach(post.id, own);
  await attach(post.id, ownPublicId(victim.id));
  await attach(reply.id, repliers);

  process.argv = ["node", "script", owner.handler];
  await import("../../scripts/delete-user-by-handler.js");
  await vi.waitFor(() => expect(disconnect).toHaveBeenCalled(), 10_000);

  expect(await prisma.user.findUnique({ where: { id: owner.id } })).toBeNull();
  expect(destroyed()).toEqual([avatar, own, repliers].sort());
});
