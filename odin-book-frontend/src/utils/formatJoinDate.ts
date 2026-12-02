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

export const formatHandle = (handler: string | null | undefined): string => {
  if (!handler) return "";
  return handler.startsWith("@") ? handler : `@${handler}`;
};
