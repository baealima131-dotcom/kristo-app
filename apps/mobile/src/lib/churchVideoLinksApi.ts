import { apiGet, apiPost } from "@/src/lib/kristoApi";
import { getKristoHeaders } from "@/src/lib/kristoHeaders";

/** More → Media → Video Links (Pastor / Trusted Host). Server: app/api/church/video-links/route.ts */

export type ChurchVideoLinkPreview = {
  provider: "youtube" | "tiktok" | "facebook";
  videoId: string;
  url: string;
  title: string;
  creatorName: string;
  thumbnailUrl: string | null;
};

export type ChurchVideoLinkRow = {
  id: string;
  hidden: boolean;
  hiddenBySystemAdmin: boolean;
  provider: string;
  url: string;
  title: string;
  creatorName: string;
  thumbnailUrl: string;
  createdAt: string;
  createdBy: string;
  canManage: boolean;
};

export type ChurchVideoLinksList = {
  churchId: string;
  churchName: string;
  role: "pastor" | "host";
  links: ChurchVideoLinkRow[];
  /** Feed rows (visible links), opened in the Home Watch as they are. */
  items: any[];
};

const PATH = "/api/church/video-links";

function fail(response: any, fallback: string): never {
  throw new Error(String(response?.error || fallback));
}

export async function fetchChurchVideoLinks(): Promise<ChurchVideoLinksList> {
  const response: any = await apiGet(PATH, { headers: getKristoHeaders() as any }, { dedupe: false });
  if (!response || response.ok !== true || !Array.isArray(response.links)) fail(response, "Video Links hazikupatikana.");
  return {
    churchId: String(response.churchId || ""),
    churchName: String(response.churchName || ""),
    role: response.role === "pastor" ? "pastor" : "host",
    links: response.links,
    items: Array.isArray(response.items) ? response.items : [],
  };
}

export async function previewChurchVideoLink(url: string): Promise<ChurchVideoLinkPreview> {
  const response: any = await apiPost(PATH, { url }, { headers: getKristoHeaders() as any });
  if (!response || response.ok !== true || !response.metadata) fail(response, "Taarifa za video hazikupatikana.");
  return response.metadata as ChurchVideoLinkPreview;
}

export async function publishChurchVideoLink(url: string): Promise<string> {
  const response: any = await apiPost(PATH, { action: "publish", url }, { headers: getKristoHeaders() as any });
  if (!response || response.ok !== true || !response.published) fail(response, "Video haikuongezwa.");
  return String(response.feedItemId || "");
}

export async function setChurchVideoLinkHidden(id: string, hidden: boolean): Promise<void> {
  const response: any = await apiPost(PATH, { action: "hide", id, hidden }, { headers: getKristoHeaders() as any });
  if (!response || response.ok !== true) fail(response, "Haikuwezekana kubadilisha video.");
}

export async function deleteChurchVideoLink(id: string): Promise<void> {
  const response: any = await apiPost(PATH, { action: "delete", id }, { headers: getKristoHeaders() as any });
  if (!response || response.ok !== true) fail(response, "Video haikufutwa.");
}
