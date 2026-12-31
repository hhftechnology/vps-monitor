import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { apiClient } from "@/lib/api-client";
import ContainerResources from "@/components/ContainerResources";
import Infrastructure from "./Infrastructure";
import LogSearch from "./LogSearch";

vi.mock("@/lib/api-client", () => ({ apiClient: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ toast: {success: vi.fn(), error: vi.fn()} }));
const request = vi.mocked(apiClient);
beforeEach(() => request.mockReset());

function CurrentRoute() {
  const location = useLocation();
  return <output>{location.pathname}{location.search}</output>;
}

function mount(view: ReactNode, route = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[route]}>{view}<CurrentRoute /></MemoryRouter>
  </QueryClientProvider>);
}

it("keeps the selected host and project when crossing an empty log segment", async () => {
  request.mockImplementation(async path => {
    const url = new URL(path, "https://monitor.invalid");
    if (url.pathname.endsWith("/status")) return {enabled:true};
    if (url.pathname.endsWith("/containers")) return {containers:[{host:"node",name:"web",composeProject:"shop",removed:true}]};
    return url.searchParams.has("cursor") ?
      {logs:[{host:"node",containerName:"web",message:"archived message",timestamp:"2025-01-02T00:00:00Z",level:"INFO"}]} :
      {logs:[],nextCursor:"first+page="};
  });
  mount(<LogSearch />, "/logs?host=node&project=shop");
  fireEvent.click(await screen.findByText("Search older logs"));
  expect(await screen.findByText("archived message")).toBeInTheDocument();
  const url = new URL(request.mock.calls.at(-1)![0], "https://monitor.invalid");
  expect(url.searchParams.get("host")).toBe("node");
  expect(url.searchParams.get("project")).toBe("shop");
  expect(url.searchParams.get("cursor")).toBe("first+page=");
});

it("shows partial host errors alongside read-only stack data", async () => {
  request.mockResolvedValue({readOnly:true,containers:[{names:["/web"],host:"node",labels:{"com.docker.compose.project":"shop"}}],hostErrors:[{host:"remote",message:"timed out"}]});
  mount(<Infrastructure />);
  expect(await screen.findByText("remote · timed out")).toBeInTheDocument();
  expect(screen.getByText("node / shop")).toBeInTheDocument();
  expect(screen.queryByText("restart")).toBeNull();
});

it("follows the new container id after confirming an image replacement", async () => {
  request.mockResolvedValueOnce({memoryBytes:0,nanoCPUs:0,restartPolicy:{name:"always"}})
    .mockResolvedValueOnce({message:"updated",new_container_id:"new-id"});
  mount(<ContainerResources host="east" id="old-id" readOnly={false} />);
  fireEvent.click(await screen.findByText("Update image"));
  fireEvent.click(await screen.findByText("Confirm"));
  expect(await screen.findByText("/container/new-id?host=east")).toBeInTheDocument();
  expect(request).toHaveBeenCalledWith("/api/v1/containers/old-id/image/update?host=east",{method:"POST"});
});
