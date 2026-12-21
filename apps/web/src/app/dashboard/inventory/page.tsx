"use client";

import { readJson } from "@/lib/api";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  ArrowUpRight,
  Banknote,
  Boxes,
  Check,
  CircleAlert,
  Download,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./inventory.module.css";

type StockStatus = "In stock" | "Low stock" | "Out of stock";

type InventoryItem = {
  id: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
  unitCost: number;
  stockValue: number;
  stockStatus: StockStatus;
  supplier: string;
  storageLocation: string;
  description: string;
  hasMovementHistory: boolean;
};

type StockMovement = {
  id: string;
  itemId: string;
  itemName: string;
  sku: string;
  type: "Stock in" | "Stock out" | "Sale";
  quantity: number;
  unit: string;
  unitCost: number;
  buyer: string;
  sellingPrice: number;
  salesTotal: number;
  isOpeningStock: boolean;
  balanceAfter: number;
  reference: string;
  notes: string;
  createdAt: string;
};

type InventoryData = {
  items: InventoryItem[];
  movements: StockMovement[];
};

type StockSummaryRow = {
  item: InventoryItem;
  openingStock: number;
  stockIn: number;
  stockOut: number;
  sales: number;
  balance: number;
};

type ItemForm = {
  name: string;
  sku: string;
  category: string;
  unit: string;
  openingQuantity: number;
  reorderLevel: number;
  unitCost: number;
  supplier: string;
  storageLocation: string;
  description: string;
};

type MovementForm = {
  itemId: string;
  type: StockMovement["type"];
  quantity: number;
  unitCost: number;
  buyer: string;
  sellingPrice: number;
  reference: string;
  notes: string;
};

const emptyData: InventoryData = { items: [], movements: [] };
const emptyItem: ItemForm = {
  name: "",
  sku: "",
  category: "Stationery",
  unit: "piece",
  openingQuantity: 0,
  reorderLevel: 0,
  unitCost: 0,
  supplier: "",
  storageLocation: "",
  description: "",
};
const defaultMovement: MovementForm = {
  itemId: "",
  type: "Stock in",
  quantity: 1,
  unitCost: 0,
  buyer: "",
  sellingPrice: 0,
  reference: "",
  notes: "",
};
const categoryOptions = ["Stationery", "Classroom", "Laboratory", "Sports", "IT & Electronics", "Furniture", "Cleaning", "Uniforms", "Other"];
const unitOptions = ["piece", "box", "pack", "set", "kg", "litre", "metre", "pair", "ream", "unit"];
const currencyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const quantityFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

function localDateValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function csvCell(value: string | number) {
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function responseMessage(value: unknown, fallback: string) {
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) return message.join(", ");
  }
  return fallback;
}

export default function InventoryPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<InventoryData>(emptyData);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState<"items" | "summary" | "movements">("items");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [movementFilter, setMovementFilter] = useState("all");
  const [itemModal, setItemModal] = useState(false);
  const [movementModal, setMovementModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState("");
  const [itemForm, setItemForm] = useState<ItemForm>(emptyItem);
  const [movementForm, setMovementForm] = useState<MovementForm>(defaultMovement);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const token = window.localStorage.getItem("educore-admin-token") ?? "";
    const response = await fetch(`http://localhost:3008/api${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...init?.headers,
      },
    });
    if (response.status === 401) {
      window.localStorage.removeItem("educore-admin-token");
      window.localStorage.removeItem("educore-admin-email");
      window.localStorage.removeItem("educore-admin-name");
      window.localStorage.removeItem("educore-school-id");
      window.localStorage.removeItem("educore-school-name");
      router.replace("/signin");
      throw new Error("Session expired. Please sign in again.");
    }
    const result: unknown = await readJson<unknown>(response);
    if (!response.ok) throw new Error(responseMessage(result, "The request could not be completed."));
    return result as T;
  }, [router]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<InventoryData>("/inventory"));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load inventory records.");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    if (!window.localStorage.getItem("educore-admin-token")) {
      router.replace("/signin");
      return;
    }
    setReady(true);
    void loadData();
  }, [loadData, router]);

  const today = localDateValue();
  const metrics = {
    itemCount: data.items.length,
    stockedItems: data.items.filter((item) => item.quantityOnHand > 0).length,
    lowStock: data.items.filter((item) => item.stockStatus === "Low stock").length,
    stockValue: data.items.reduce((total, item) => total + item.stockValue, 0),
    salesValue: data.movements.reduce((total, movement) => total + (movement.type === "Sale" ? movement.salesTotal : 0), 0),
  };
  const categories = [...new Set([...categoryOptions, ...data.items.map((item) => item.category)])].sort((left, right) => left.localeCompare(right));
  const filteredItems = useMemo(() => data.items.filter((item) => {
    const searchable = `${item.name} ${item.sku} ${item.category} ${item.supplier} ${item.storageLocation}`.toLowerCase();
    const statusMatches = stockFilter === "all"
      || (stockFilter === "in-stock" && item.stockStatus === "In stock")
      || (stockFilter === "low-stock" && item.stockStatus === "Low stock")
      || (stockFilter === "out-of-stock" && item.stockStatus === "Out of stock");
    return searchable.includes(search.trim().toLowerCase())
      && (categoryFilter === "all" || item.category === categoryFilter)
      && statusMatches;
  }).sort((left, right) => left.name.localeCompare(right.name)), [data.items, search, categoryFilter, stockFilter]);
  const filteredMovements = useMemo(() => data.movements.filter((movement) => {
    const searchable = `${movement.id} ${movement.itemName} ${movement.sku} ${movement.buyer} ${movement.reference} ${movement.notes}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase())
      && (movementFilter === "all" || movement.type === movementFilter);
  }), [data.movements, search, movementFilter]);
  const summaryItems = useMemo(() => data.items.filter((item) => {
    const searchable = `${item.name} ${item.sku} ${item.category}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase())
      && (categoryFilter === "all" || item.category === categoryFilter);
  }).sort((left, right) => left.name.localeCompare(right.name)), [data.items, search, categoryFilter]);
  const stockSummary = useMemo<StockSummaryRow[]>(() => summaryItems.map((item) => {
    const movements = data.movements.filter((movement) => movement.itemId === item.id);
    const sum = (selected: StockMovement[]) => Math.round(selected.reduce((total, movement) => total + movement.quantity, 0) * 1000) / 1000;
    return {
      item,
      openingStock: sum(movements.filter((movement) => movement.isOpeningStock)),
      stockIn: sum(movements.filter((movement) => movement.type === "Stock in" && !movement.isOpeningStock)),
      stockOut: sum(movements.filter((movement) => movement.type === "Stock out")),
      sales: sum(movements.filter((movement) => movement.type === "Sale")),
      balance: item.quantityOnHand,
    };
  }), [summaryItems, data.movements]);
  const selectedMovementItem = data.items.find((item) => item.id === movementForm.itemId);

  function startCreateItem() {
    setEditingItemId("");
    setItemForm(emptyItem);
    setModalError("");
    setError("");
    setNotice("");
    setItemModal(true);
  }

  function startEditItem(item: InventoryItem) {
    setEditingItemId(item.id);
    setItemForm({
      name: item.name,
      sku: item.sku,
      category: item.category,
      unit: item.unit,
      openingQuantity: 0,
      reorderLevel: item.reorderLevel,
      unitCost: item.unitCost,
      supplier: item.supplier,
      storageLocation: item.storageLocation,
      description: item.description,
    });
    setModalError("");
    setItemModal(true);
  }

  function startMovement(itemId = "", type: StockMovement["type"] = "Stock in") {
    const item = data.items.find((record) => record.id === itemId);
    setMovementForm({
      ...defaultMovement,
      itemId,
      type,
      unitCost: item?.unitCost ?? 0,
    });
    setModalError("");
    setError("");
    setNotice("");
    setMovementModal(true);
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    const { openingQuantity, ...itemDetails } = itemForm;
    const path = `/inventory/items${editingItemId ? `/${encodeURIComponent(editingItemId)}` : ""}`;
    const payload = editingItemId ? itemDetails : { ...itemDetails, openingQuantity };
    try {
      await request(path, { method: editingItemId ? "PATCH" : "POST", body: JSON.stringify(payload) });
      setItemModal(false);
      setNotice(editingItemId ? "Inventory item details updated." : "Item added to inventory.");
      await loadData();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : "Could not save this inventory item.");
    } finally {
      setSaving(false);
    }
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    try {
      await request("/inventory/movements", { method: "POST", body: JSON.stringify(movementForm) });
      setMovementModal(false);
      setActiveTab("movements");
      setMovementFilter("all");
      setNotice(movementForm.type === "Sale" ? "Sale recorded and stock updated." : `${movementForm.type} recorded successfully.`);
      await loadData();
    } catch (movementError) {
      setModalError(movementError instanceof Error ? movementError.message : "Could not record this stock movement.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem() {
    if (!deleteTarget) return;
    setSaving(true);
    setError("");
    try {
      await request(`/inventory/items/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      setDeleteTarget(null);
      setNotice("Inventory item removed.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not remove this item.");
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  }

  function exportRows() {
    const rows: Array<Array<string | number>> = activeTab === "items"
      ? [
        ["Item ID", "Item", "SKU", "Category", "Unit", "On hand", "Reorder level", "Status", "Unit cost (INR)", "Stock value (INR)", "Supplier", "Storage location"],
        ...filteredItems.map((item) => [
          item.id, item.name, item.sku, item.category, item.unit, item.quantityOnHand, item.reorderLevel,
          item.stockStatus, item.unitCost.toFixed(2), item.stockValue.toFixed(2), item.supplier, item.storageLocation,
        ]),
      ]
      : activeTab === "summary"
        ? [
          ["Item ID", "Item", "SKU", "Category", "Unit", "Opening stock", "Stock in", "Stock out", "Sales", "Balance"],
          ...stockSummary.map((row) => [
            row.item.id, row.item.name, row.item.sku, row.item.category, row.item.unit,
            row.openingStock, row.stockIn, row.stockOut, row.sales, row.balance,
          ]),
        ]
        : [
        ["Movement ID", "Date", "Item", "SKU", "Type", "Buyer", "Quantity", "Unit", "Balance after", "Unit cost (INR)", "Selling price (INR)", "Sales total (INR)", "Reference", "Notes"],
        ...filteredMovements.map((movement) => [
          movement.id, formatDate(movement.createdAt), movement.itemName, movement.sku, movement.type, movement.buyer,
          movement.quantity, movement.unit, movement.balanceAfter, movement.unitCost.toFixed(2),
          movement.sellingPrice.toFixed(2), movement.salesTotal.toFixed(2), movement.reference, movement.notes,
        ]),
      ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `inventory-${activeTab}-${today}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!ready) return null;

  const visibleCount = activeTab === "items" ? filteredItems.length : activeTab === "summary" ? stockSummary.length : filteredMovements.length;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><Boxes size={20} /></div>
        <div className={styles.heading}><span>School ERP · Operations</span><h1>Inventory</h1><p>Track supplies, equipment, stock levels, and every movement.</p></div>
        <button className={styles.setupLink} onClick={() => router.push("/dashboard/library")}><Package size={15} /> Library <ArrowUpRight size={13} /></button>
      </header>

      {error && <div className={styles.errorBanner} role="alert">{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {notice && <div className={styles.noticeBanner} role="status"><Check size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

      <section className={styles.stats} aria-label="Inventory summary">
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.blue}`}><Boxes size={19} /></div><div><span>Catalog items</span><strong>{metrics.itemCount}</strong><small>Unique supply records</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.violet}`}><Package size={19} /></div><div><span>Items with stock</span><strong>{metrics.stockedItems}</strong><small>Currently available to use</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.orange}`}><CircleAlert size={19} /></div><div><span>Low stock</span><strong>{metrics.lowStock}</strong><small>At or below reorder level</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.green}`}><ArrowUpFromLine size={19} /></div><div><span>Stock value</span><strong>{currencyFormat.format(metrics.stockValue)}</strong><small>Estimated current value</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.teal}`}><Banknote size={19} /></div><div><span>Sales recorded</span><strong>{currencyFormat.format(metrics.salesValue)}</strong><small>Lifetime sales total</small></div></article>
      </section>

      <section className={styles.workspace}>
        <div className={styles.workspaceHeader}>
          <div className={styles.tabs} role="tablist" aria-label="Inventory management">
            <button role="tab" aria-selected={activeTab === "items"} className={activeTab === "items" ? styles.activeTab : ""} onClick={() => { setActiveTab("items"); setSearch(""); }}>Items <span>{data.items.length}</span></button>
            <button role="tab" aria-selected={activeTab === "summary"} className={activeTab === "summary" ? styles.activeTab : ""} onClick={() => { setActiveTab("summary"); setSearch(""); }}>Stock summary <span>{data.items.length}</span></button>
            <button role="tab" aria-selected={activeTab === "movements"} className={activeTab === "movements" ? styles.activeTab : ""} onClick={() => { setActiveTab("movements"); setSearch(""); }}>Stock movements <span>{data.movements.length}</span></button>
          </div>
          <div className={styles.headerActions}>
            <button className={styles.secondaryButton} onClick={exportRows} disabled={!visibleCount}><Download size={15} /> Export CSV</button>
            <button className={styles.secondaryButton} onClick={() => startMovement()} disabled={!data.items.length}><ArrowDownToLine size={15} /> Record stock / sale</button>
            <button className={styles.primaryButton} onClick={startCreateItem}><Plus size={15} /> Add item</button>
          </div>
        </div>

        <div className={styles.filters}>
          <label className={styles.search}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={activeTab === "items" ? "Search by item, SKU, supplier, location…" : activeTab === "summary" ? "Search stock summary by item, SKU…" : "Search movements by item, reference…"} aria-label="Search inventory" /></label>
          {activeTab !== "movements" ? (
            <>
              <label><span>Category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="all">All categories</option>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
              {activeTab === "items" && <label><span>Stock status</span><select value={stockFilter} onChange={(event) => setStockFilter(event.target.value)}><option value="all">All stock</option><option value="in-stock">In stock</option><option value="low-stock">Low stock</option><option value="out-of-stock">Out of stock</option></select></label>}
            </>
          ) : (
            <label><span>Movement type</span><select value={movementFilter} onChange={(event) => setMovementFilter(event.target.value)}><option value="all">All movements</option><option>Stock in</option><option>Stock out</option><option>Sale</option></select></label>
          )}
        </div>

        {loading ? <div className={styles.emptyState}>Loading inventory records…</div> : activeTab === "items" ? (
          filteredItems.length ? (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Item</th><th>Category / SKU</th><th>Storage / supplier</th><th>On hand</th><th>Stock status</th><th>Value</th><th>Actions</th></tr></thead>
                <tbody>{filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td><div className={styles.itemCell}><div className={styles.itemIcon}><Package size={17} /></div><div><strong>{item.name}</strong><small>{item.description || item.id}</small></div></div></td>
                    <td><strong>{item.category}</strong><small>{item.sku || "No SKU"}</small></td>
                    <td><strong>{item.storageLocation || "Location not set"}</strong><small>{item.supplier || "Supplier not set"}</small></td>
                    <td><strong>{quantityFormat.format(item.quantityOnHand)} {item.unit}</strong><small>Reorder at {quantityFormat.format(item.reorderLevel)} {item.unit}</small></td>
                    <td><span className={`${styles.stockBadge} ${item.stockStatus === "In stock" ? styles.inStock : item.stockStatus === "Low stock" ? styles.lowStock : styles.outOfStock}`}>{item.stockStatus}</span></td>
                    <td><strong>{currencyFormat.format(item.stockValue)}</strong><small>{currencyFormat.format(item.unitCost)} / {item.unit}</small></td>
                    <td><div className={styles.rowActions}>
                      <button onClick={() => startMovement(item.id, "Stock in")} aria-label={`Add stock for ${item.name}`}><ArrowDownToLine size={14} /> In</button>
                      <button onClick={() => startMovement(item.id, "Stock out")} disabled={item.quantityOnHand <= 0} aria-label={`Issue stock for ${item.name}`}><ArrowUpFromLine size={14} /> Out</button>
                      <button onClick={() => startMovement(item.id, "Sale")} disabled={item.quantityOnHand <= 0} aria-label={`Record sale for ${item.name}`}><Banknote size={14} /> Sell</button>
                      <button onClick={() => startEditItem(item)} aria-label={`Edit ${item.name}`}><Pencil size={14} /></button>
                      <button className={styles.deleteButton} onClick={() => setDeleteTarget(item)} disabled={item.quantityOnHand > 0 || item.hasMovementHistory} title={item.quantityOnHand > 0 ? "Record stock out before deleting" : item.hasMovementHistory ? "Items with movement history cannot be deleted" : "Delete item"} aria-label={`Delete ${item.name}`}><Trash2 size={14} /></button>
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing {filteredItems.length} item{filteredItems.length === 1 ? "" : "s"} · {filteredItems.filter((item) => item.quantityOnHand > 0).length} with stock on hand</div>
            </div>
          ) : (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}><Boxes size={22} /></div><h3>{data.items.length ? "No items match these filters" : "Your inventory is empty"}</h3>
              <p>{data.items.length ? "Try another search, category, or stock status." : "Add supplies or equipment to track stock levels, suppliers, and value."}</p>
              {!data.items.length && <button className={styles.primaryButton} onClick={startCreateItem}><Plus size={15} /> Add first item</button>}
            </div>
          )
        ) : activeTab === "summary" ? (
          stockSummary.length ? (
            <div className={styles.tableWrap}>
              <div className={styles.summaryNote}><strong>All-time stock reconciliation</strong><span>Opening stock + stock in − stock out − sales = current balance</span></div>
              <table>
                <thead><tr><th>Item</th><th>Category / unit</th><th>Opening stock</th><th>Stock in</th><th>Stock out</th><th>Sales</th><th>Balance</th></tr></thead>
                <tbody>{stockSummary.map((row) => (
                  <tr key={row.item.id}>
                    <td><div className={styles.itemCell}><div className={styles.itemIcon}><Package size={17} /></div><div><strong>{row.item.name}</strong><small>{row.item.sku || row.item.id}</small></div></div></td>
                    <td><strong>{row.item.category}</strong><small>{row.item.unit}</small></td>
                    <td><strong>{quantityFormat.format(row.openingStock)} {row.item.unit}</strong></td>
                    <td><strong className={styles.positiveQuantity}>+{quantityFormat.format(row.stockIn)} {row.item.unit}</strong></td>
                    <td><strong className={styles.negativeQuantity}>−{quantityFormat.format(row.stockOut)} {row.item.unit}</strong></td>
                    <td><strong className={styles.negativeQuantity}>−{quantityFormat.format(row.sales)} {row.item.unit}</strong></td>
                    <td><strong>{quantityFormat.format(row.balance)} {row.item.unit}</strong></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing all-time stock reconciliation for {stockSummary.length} item{stockSummary.length === 1 ? "" : "s"}</div>
            </div>
          ) : (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}><Boxes size={22} /></div><h3>{data.items.length ? "No items match these filters" : "No stock summary yet"}</h3>
              <p>{data.items.length ? "Try another search or category." : "Add inventory items and record opening stock or movements to build a stock summary."}</p>
            </div>
          )
        ) : filteredMovements.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Movement</th><th>Date / reference</th><th>Item / buyer</th><th>Quantity</th><th>Balance after</th><th>Price / sales</th><th>Notes</th></tr></thead>
              <tbody>{filteredMovements.map((movement) => (
                <tr key={movement.id}>
                  <td><span className={`${styles.movementBadge} ${movement.type === "Stock in" ? styles.inMovement : movement.type === "Sale" ? styles.saleMovement : styles.outMovement}`}>{movement.type === "Stock in" ? <ArrowDownToLine size={13} /> : movement.type === "Sale" ? <Banknote size={13} /> : <ArrowUpFromLine size={13} />}{movement.type}</span><small>{movement.id}</small></td>
                  <td><strong>{formatDate(movement.createdAt)}</strong><small>{movement.reference || "No reference"}</small></td>
                  <td><strong>{movement.itemName}</strong><small>{movement.type === "Sale" ? `Buyer: ${movement.buyer}` : movement.sku || "No SKU"}</small></td>
                  <td><strong className={movement.type === "Stock in" ? styles.positiveQuantity : styles.negativeQuantity}>{movement.type === "Stock in" ? "+" : "−"}{quantityFormat.format(movement.quantity)} {movement.unit}</strong></td>
                  <td><strong>{quantityFormat.format(movement.balanceAfter)} {movement.unit}</strong></td>
                  <td><strong>{currencyFormat.format(movement.type === "Sale" ? movement.sellingPrice : movement.unitCost)}</strong><small>{movement.type === "Sale" ? `Sale total ${currencyFormat.format(movement.salesTotal)}` : `Cost per ${movement.unit}`}</small></td>
                  <td>{movement.notes || "—"}</td>
                </tr>
              ))}</tbody>
            </table>
            <div className={styles.tableFooter}>Showing {filteredMovements.length} stock movement record{filteredMovements.length === 1 ? "" : "s"}</div>
          </div>
        ) : (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}><ArrowDownToLine size={22} /></div><h3>{data.movements.length ? "No movements match this filter" : "No stock movements yet"}</h3>
            <p>{data.movements.length ? "Try another search or movement type." : "Opening stock, receipts, and issues will be recorded here as an audit trail."}</p>
            {!data.movements.length && <button className={styles.primaryButton} onClick={() => startMovement()} disabled={!data.items.length}><Plus size={15} /> Record stock movement</button>}
          </div>
        )}
      </section>

      {itemModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setItemModal(false); }}>
          <form className={styles.modal} onSubmit={saveItem} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>INVENTORY CATALOG</span><h2>{editingItemId ? "Edit inventory item" : "Add inventory item"}</h2><p>Set item details, stock unit, and reorder threshold.</p></div><button type="button" className={styles.closeButton} onClick={() => setItemModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Item name<input required maxLength={160} value={itemForm.name} onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })} placeholder="e.g. A4 printer paper" /></label>
              <label>Category<select required value={itemForm.category} onChange={(event) => setItemForm({ ...itemForm, category: event.target.value })}>{[...new Set([...categoryOptions, itemForm.category])].map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>SKU / item code <span className={styles.optional}>(optional)</span><input maxLength={50} value={itemForm.sku} onChange={(event) => setItemForm({ ...itemForm, sku: event.target.value })} placeholder="e.g. STA-PAP-001" /></label>
              <label>Unit of measure<select required value={itemForm.unit} onChange={(event) => setItemForm({ ...itemForm, unit: event.target.value })}>{[...new Set([...unitOptions, itemForm.unit])].map((unit) => <option key={unit}>{unit}</option>)}</select></label>
              {!editingItemId && <label>Opening quantity<input type="number" min={0} max={100000000} step="0.001" required value={itemForm.openingQuantity} onChange={(event) => setItemForm({ ...itemForm, openingQuantity: Number(event.target.value) })} /></label>}
              <label>Reorder level<input type="number" min={0} max={100000000} step="0.001" required value={itemForm.reorderLevel} onChange={(event) => setItemForm({ ...itemForm, reorderLevel: Number(event.target.value) })} /></label>
              <label>Unit cost (INR)<input type="number" min={0} max={100000000} step="0.01" required value={itemForm.unitCost} onChange={(event) => setItemForm({ ...itemForm, unitCost: Number(event.target.value) })} /></label>
              <label>Supplier <span className={styles.optional}>(optional)</span><input maxLength={120} value={itemForm.supplier} onChange={(event) => setItemForm({ ...itemForm, supplier: event.target.value })} /></label>
              <label>Storage location <span className={styles.optional}>(optional)</span><input maxLength={100} value={itemForm.storageLocation} onChange={(event) => setItemForm({ ...itemForm, storageLocation: event.target.value })} placeholder="e.g. Store room A · Rack 3" /></label>
              <label className={styles.fullWidth}>Description <span className={styles.optional}>(optional)</span><textarea rows={3} maxLength={500} value={itemForm.description} onChange={(event) => setItemForm({ ...itemForm, description: event.target.value })} /></label>
            </div>
            {editingItemId && <div className={styles.modalHint}>Use stock movements to change the quantity on hand; this keeps the inventory ledger accurate.</div>}
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setItemModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingItemId ? "Save changes" : "Add item"}</button></div>
          </form>
        </div>
      )}

      {movementModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setMovementModal(false); }}>
          <form className={styles.modal} onSubmit={saveMovement} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>STOCK LEDGER</span><h2>Record stock or sale</h2><p>Record receipts, internal issues, or sales. Stock reductions cannot exceed available stock.</p></div><button type="button" className={styles.closeButton} onClick={() => setMovementModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Inventory item<select required value={movementForm.itemId} onChange={(event) => {
                const item = data.items.find((record) => record.id === event.target.value);
                setMovementForm({ ...movementForm, itemId: event.target.value, unitCost: item?.unitCost ?? 0 });
              }}><option value="">Select an item</option>{data.items.map((item) => <option value={item.id} key={item.id}>{item.name} · {quantityFormat.format(item.quantityOnHand)} {item.unit} available</option>)}</select></label>
              <label>Movement type<select value={movementForm.type} onChange={(event) => setMovementForm({ ...movementForm, type: event.target.value as MovementForm["type"] })}><option>Stock in</option><option>Stock out</option><option>Sale</option></select></label>
              <label>Quantity<input type="number" min="0.001" max={100000000} step="0.001" required value={movementForm.quantity} onChange={(event) => setMovementForm({ ...movementForm, quantity: Number(event.target.value) })} /></label>
              {movementForm.type === "Stock in" && <label>Purchase unit cost (INR)<input type="number" min={0} max={100000000} step="0.01" required value={movementForm.unitCost} onChange={(event) => setMovementForm({ ...movementForm, unitCost: Number(event.target.value) })} /></label>}
              {movementForm.type === "Sale" && <>
                <label>Buyer / customer<input required maxLength={120} value={movementForm.buyer} onChange={(event) => setMovementForm({ ...movementForm, buyer: event.target.value })} placeholder="Student, parent, or customer name" /></label>
                <label>Selling price per {selectedMovementItem?.unit ?? "unit"} (INR)<input type="number" min="0.01" max={100000000} step="0.01" required value={movementForm.sellingPrice} onChange={(event) => setMovementForm({ ...movementForm, sellingPrice: Number(event.target.value) })} /></label>
              </>}
              <label>Reference <span className={styles.optional}>(optional)</span><input maxLength={100} value={movementForm.reference} onChange={(event) => setMovementForm({ ...movementForm, reference: event.target.value })} placeholder="Invoice, requisition, or voucher no." /></label>
              <label className={styles.fullWidth}>Notes <span className={styles.optional}>(optional)</span><textarea rows={3} maxLength={500} value={movementForm.notes} onChange={(event) => setMovementForm({ ...movementForm, notes: event.target.value })} placeholder={movementForm.type === "Stock in" ? "Supplier delivery details" : movementForm.type === "Sale" ? "Optional sale details" : "Issue recipient or purpose"} /></label>
            </div>
            {selectedMovementItem && <div className={styles.stockPreview}><Package size={15} /><span>Current balance: <strong>{quantityFormat.format(selectedMovementItem.quantityOnHand)} {selectedMovementItem.unit}</strong></span></div>}
            {movementForm.type === "Sale" && <div className={styles.salePreview}><Banknote size={15} /><span>Sale total: <strong>{currencyFormat.format(movementForm.quantity * movementForm.sellingPrice)}</strong></span></div>}
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setMovementModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving || !data.items.length}>{saving ? "Recording…" : "Record movement"}</button></div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setDeleteTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="delete-inventory-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.deleteIconWrap}><Trash2 size={18} /></div><h2 id="delete-inventory-title">Delete this item?</h2>
            <p><strong>{deleteTarget.name}</strong> will be removed. Items with stock on hand or movement history cannot be deleted.</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={saving}>Keep item</button><button className={styles.deleteConfirm} onClick={() => { void deleteItem(); }} disabled={saving}>{saving ? "Deleting…" : "Delete item"}</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
