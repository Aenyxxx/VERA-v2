// DataTable's optional Total row (decision 57 Reports): a <tfoot> row keyed by column id, under every page; a column
// without a key gets an empty cell; nothing while loading or without the prop.
// Decision 61: card mode. Below md, a table with `mobileCard` shows one card per row (same states, pager and footer);
// without the prop, or from md up, the table as before.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BELOW_MD_QUERY } from "@/lib/useMediaQuery";

import { DataTable } from "./DataTable";

const columns = [
  { id: "role", accessorKey: "role", header: "Job role" },
  { id: "client", accessorKey: "client", header: "Client" },
  { id: "endorsed", accessorKey: "endorsed", header: "Endorsed" },
];
const data = [
  { role: "Cashier", client: "Kabayan Mart", endorsed: 2 },
  { role: "Store Crew", client: "ClayGo", endorsed: 1 },
];

describe("DataTable totals", () => {
  it("a Total row in the footer, cells by column id, empty where there is no key", () => {
    render(<DataTable columns={columns} data={data} totals={{ role: "Total", endorsed: 3 }} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(4); // header + 2 rows + total
    const total = rows.at(-1);
    expect(total.closest("tfoot")).not.toBeNull();
    expect(within(total).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Total", "", "3"]);
  });

  it("no totals prop → no footer; loading → no footer", () => {
    const { rerender } = render(<DataTable columns={columns} data={data} />);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("table").querySelector("tfoot")).toBeNull();
    rerender(<DataTable columns={columns} data={data} isLoading totals={{ role: "Total" }} />);
    expect(screen.getByRole("table").querySelector("tfoot")).toBeNull();
  });

  it("with paging, the Total row stays under each page", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ role: `Role ${i}`, client: "C", endorsed: 1 }));
    render(<DataTable columns={columns} data={many} pageSize={10} totals={{ role: "Total", endorsed: 12 }} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(12); // header + 10 + total
    expect(within(rows.at(-1)).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Total", "", "12"]);
  });
});

/** Below md when `isPhone`; only the DataTable's own query matches, so the test also checks which query it asks. */
function stubWidth(isPhone) {
  window.matchMedia = vi.fn((query) => ({
    matches: isPhone && query === BELOW_MD_QUERY,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}
const card = (row) => (
  <p>
    {row.role} at {row.client}
  </p>
);

describe("DataTable card mode (decision 61)", () => {
  afterEach(() => {
    delete window.matchMedia;
  });

  it("phone + mobileCard: one card per row from row.original, no table", () => {
    stubWidth(true);
    render(<DataTable columns={columns} data={data} mobileCard={card} />);
    expect(window.matchMedia).toHaveBeenCalledWith(BELOW_MD_QUERY);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Cashier at Kabayan Mart", "Store Crew at ClayGo"]);
  });

  it("phone without mobileCard: the table as before (every other caller, e.g. Reports with totals)", () => {
    stubWidth(true);
    render(<DataTable columns={columns} data={data} totals={{ role: "Total", endorsed: 3 }} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows.at(-1)).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Total", "", "3"]);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("desktop (md and up, or no matchMedia) with mobileCard: the table, no cards", () => {
    stubWidth(false);
    const { unmount } = render(<DataTable columns={columns} data={data} mobileCard={card} />);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("Cashier at Kabayan Mart")).not.toBeInTheDocument();
    unmount();
    delete window.matchMedia;
    render(<DataTable columns={columns} data={data} mobileCard={card} />);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("phone, client paging: the cards of the current page and the same pager", async () => {
    stubWidth(true);
    const user = userEvent.setup();
    const many = Array.from({ length: 12 }, (_, i) => ({ role: `Role ${i + 1}`, client: "C", endorsed: 1 }));
    render(<DataTable columns={columns} data={many} pageSize={10} mobileCard={card} />);
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByText("Showing 1–10 of 12")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next" }));
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["Role 11 at C", "Role 12 at C"]);
    expect(screen.getByText("Showing 11–12 of 12")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("phone loading: a busy list of placeholder cards, no table, no footer", () => {
    stubWidth(true);
    render(<DataTable columns={columns} data={[]} isLoading mobileCard={card} footer={<span>Server pager</span>} />);
    const list = screen.getByRole("list");
    expect(list).toHaveAttribute("aria-busy", "true");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list.textContent).toBe(""); // placeholders only, no card content
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Server pager")).not.toBeInTheDocument();
  });

  it("phone: the footer (a server pager) shows under the cards", () => {
    stubWidth(true);
    render(<DataTable columns={columns} data={data} mobileCard={card} footer={<span>Server pager</span>} />);
    const list = screen.getByRole("list");
    const footer = screen.getByText("Server pager");
    expect(list).not.toHaveAttribute("aria-busy");
    expect(list.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("phone: the empty, no-match and error states are the table's", async () => {
    stubWidth(true);
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(<DataTable columns={columns} data={[]} mobileCard={card} empty={{ title: "No roles yet" }} />);
    expect(screen.getByText("No roles yet")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    rerender(<DataTable columns={columns} data={[]} mobileCard={card} isFiltered />);
    expect(screen.getByText("No matches")).toBeInTheDocument();
    expect(screen.getByText("Try a different search or clear the filters.")).toBeInTheDocument();
    rerender(<DataTable columns={columns} data={data} mobileCard={card} isError onRetry={onRetry} />);
    expect(screen.getByText("This list could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
