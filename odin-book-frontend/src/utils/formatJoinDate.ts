const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const formatJoinDate = (date: string | Date): string => {
  const joinDate = new Date(date);
  const month = months[joinDate.getMonth()];
  const year = joinDate.getFullYear();
  return `Joined ${month} ${year}`;
};

export const formatTimeDifference = (createdAt: string | Date): string => {
  const now = new Date();
  const postDate = new Date(createdAt);
  const diffInSeconds = Math.floor((now.getTime() - postDate.getTime()) / 1000);

  if (diffInSeconds < 60) return `${diffInSeconds}s`;
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h`;
  if (diffInSeconds < 2592000) {
    return postDate.toLocaleString("default", { day: "numeric", month: "short" });
  }
  return postDate.toLocaleString("default", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export const formatPostTimestamp = (timestamp: string | Date): string => {
  const date = new Date(timestamp);
  const timeString = date.toLocaleString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const dateString = date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  return `${timeString} · ${dateString}`;
};

export const formatHandle = (handler: string | null | undefined): string => {
  if (!handler) return "";
  return handler.startsWith("@") ? handler : `@${handler}`;
};
