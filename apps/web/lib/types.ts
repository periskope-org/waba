export type Role = "owner" | "admin" | "member";
export type Me = {
  user: { email: string; name: string | null; role: Role };
  workspace: { id: string; name: string };
  workspaces: { id: string; name: string; role: Role }[];
  site_origin: string;
  mcp_url: string;
};
