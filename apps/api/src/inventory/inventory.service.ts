import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type InventoryItemInput = {
  name: string;
  sku: string;
  category: string;
  unit: string;
  reorderLevel: number;
  unitCost: number;
  supplier: string;
  storageLocation: string;
  description: string;
};

export type CreateInventoryItemInput = InventoryItemInput & {
  openingQuantity: number;
};

export type InventoryMovementInput = {
  itemId: string;
  type: "Stock in" | "Stock out" | "Sale";
  quantity: number;
  unitCost?: number;
  buyer?: string;
  sellingPrice?: number;
  reference?: string;
  notes?: string;
};

type InventoryItem = InventoryItemInput & {
  id: string;
  schoolId?: string;
  quantityOnHand: number;
  createdAt: string;
  updatedAt: string;
};

type InventoryMovement = {
  id: string;
  schoolId?: string;
  itemId: string;
  itemName: string;
  sku: string;
  type: "Stock in" | "Stock out" | "Sale";
  quantity: number;
  unit: string;
  unitCost: number;
  buyer?: string;
  sellingPrice?: number;
  salesTotal?: number;
  isOpeningStock?: boolean;
  balanceAfter: number;
  reference: string;
  notes: string;
  createdAt: string;
};

type InventoryStore = {
  items: InventoryItem[];
  movements: InventoryMovement[];
};

const emptyStore = (): InventoryStore => ({ items: [], movements: [] });
const movementTypes: InventoryMovement["type"][] = ["Stock in", "Stock out", "Sale"];

function isInventoryItem(value: unknown): value is InventoryItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === "string"
    && typeof item.name === "string"
    && typeof item.sku === "string"
    && typeof item.category === "string"
    && typeof item.unit === "string"
    && typeof item.reorderLevel === "number"
    && Number.isFinite(item.reorderLevel)
    && typeof item.unitCost === "number"
    && Number.isFinite(item.unitCost)
    && typeof item.supplier === "string"
    && typeof item.storageLocation === "string"
    && typeof item.description === "string"
    && typeof item.quantityOnHand === "number"
    && Number.isFinite(item.quantityOnHand)
    && typeof item.createdAt === "string"
    && typeof item.updatedAt === "string"
    && (item.schoolId === undefined || typeof item.schoolId === "string");
}

function isInventoryMovement(value: unknown): value is InventoryMovement {
  if (!value || typeof value !== "object") return false;
  const movement = value as Record<string, unknown>;
  return typeof movement.id === "string"
    && typeof movement.itemId === "string"
    && typeof movement.itemName === "string"
    && typeof movement.sku === "string"
    && movementTypes.includes(movement.type as InventoryMovement["type"])
    && typeof movement.quantity === "number"
    && Number.isFinite(movement.quantity)
    && typeof movement.unit === "string"
    && typeof movement.unitCost === "number"
    && Number.isFinite(movement.unitCost)
    && (movement.buyer === undefined || typeof movement.buyer === "string")
    && (movement.sellingPrice === undefined || (typeof movement.sellingPrice === "number" && Number.isFinite(movement.sellingPrice)))
    && (movement.salesTotal === undefined || (typeof movement.salesTotal === "number" && Number.isFinite(movement.salesTotal)))
    && (movement.isOpeningStock === undefined || typeof movement.isOpeningStock === "boolean")
    && typeof movement.balanceAfter === "number"
    && Number.isFinite(movement.balanceAfter)
    && typeof movement.reference === "string"
    && typeof movement.notes === "string"
    && typeof movement.createdAt === "string"
    && (movement.schoolId === undefined || typeof movement.schoolId === "string");
}

function normalizedSku(value: string) {
  return value.trim().replace(/[\s-]/g, "").toUpperCase();
}

@Injectable()
export class InventoryService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "inventory.json");
  private store = emptyStore();
  private mutationQueue: Promise<void> = Promise.resolve();

  async onModuleInit() {
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!parsed || typeof parsed !== "object" || !("items" in parsed) || !("movements" in parsed)) {
        throw new Error(`Inventory data file has an invalid format: ${this.dataFile}`);
      }
      const inventory = parsed as Record<string, unknown>;
      if (!Array.isArray(inventory.items) || !inventory.items.every(isInventoryItem)
        || !Array.isArray(inventory.movements) || !inventory.movements.every(isInventoryMovement)) {
        throw new Error(`Inventory data file has an invalid format: ${this.dataFile}`);
      }
      this.store = { items: inventory.items, movements: inventory.movements };
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.store = emptyStore();
        await this.writeStore(this.store);
        return;
      }
      throw error;
    }
  }

  findAll(schoolId?: string) {
    const items = this.store.items.filter((item) => item.schoolId === schoolId);
    const movements = this.store.movements
      .filter((movement) => movement.schoolId === schoolId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .map((movement) => ({
        ...movement,
        buyer: movement.buyer ?? "",
        sellingPrice: movement.sellingPrice ?? 0,
        salesTotal: movement.salesTotal ?? 0,
        isOpeningStock: movement.isOpeningStock ?? (movement.type === "Stock in" && movement.reference === "OPENING" && movement.notes === "Opening stock"),
      }));
    const movedItemIds = new Set(movements.map((movement) => movement.itemId));
    return {
      items: items
        .map((item) => ({
          ...item,
          stockStatus: item.quantityOnHand === 0
            ? "Out of stock"
            : item.reorderLevel > 0 && item.quantityOnHand <= item.reorderLevel
              ? "Low stock"
              : "In stock",
          stockValue: this.toMoney(item.quantityOnHand * item.unitCost),
          hasMovementHistory: movedItemIds.has(item.id),
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      movements,
    };
  }

  async createItem(input: CreateInventoryItemInput, schoolId?: string) {
    this.validateItem(input);
    this.validateQuantity(input.openingQuantity, "Opening quantity");
    return this.mutate((current) => {
      this.ensureUniqueSku(current.items, input.sku, schoolId);
      const timestamp = new Date().toISOString();
      const item: InventoryItem = {
        id: `INV-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        name: input.name.trim(),
        sku: input.sku.trim(),
        category: input.category.trim(),
        unit: input.unit.trim(),
        reorderLevel: this.toQuantity(input.reorderLevel),
        unitCost: this.toMoney(input.unitCost),
        supplier: input.supplier.trim(),
        storageLocation: input.storageLocation.trim(),
        description: input.description.trim(),
        quantityOnHand: this.toQuantity(input.openingQuantity),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const movement: InventoryMovement | undefined = item.quantityOnHand > 0
        ? {
          id: `MOV-${randomUUID().slice(0, 8).toUpperCase()}`,
          schoolId,
          itemId: item.id,
          itemName: item.name,
          sku: item.sku,
          type: "Stock in",
          quantity: item.quantityOnHand,
          unit: item.unit,
          unitCost: item.unitCost,
          isOpeningStock: true,
          balanceAfter: item.quantityOnHand,
          reference: "OPENING",
          notes: "Opening stock",
          createdAt: timestamp,
        }
        : undefined;
      return {
        next: {
          ...current,
          items: [item, ...current.items],
          movements: movement ? [movement, ...current.movements] : current.movements,
        },
        result: item,
      };
    });
  }

  async updateItem(id: string, input: InventoryItemInput, schoolId?: string) {
    this.validateItem(input);
    return this.mutate((current) => {
      const index = current.items.findIndex((item) => item.id === id && item.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Inventory item not found");
      const existing = current.items[index];
      this.ensureUniqueSku(current.items, input.sku, schoolId, id);
      if (existing.quantityOnHand > 0 && input.unit.trim() !== existing.unit) {
        throw new BadRequestException("Unit cannot be changed while stock is on hand");
      }
      const item: InventoryItem = {
        ...existing,
        name: input.name.trim(),
        sku: input.sku.trim(),
        category: input.category.trim(),
        unit: input.unit.trim(),
        reorderLevel: this.toQuantity(input.reorderLevel),
        unitCost: this.toMoney(input.unitCost),
        supplier: input.supplier.trim(),
        storageLocation: input.storageLocation.trim(),
        description: input.description.trim(),
        updatedAt: new Date().toISOString(),
      };
      const items = [...current.items];
      items[index] = item;
      return { next: { ...current, items }, result: item };
    });
  }

  async removeItem(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const item = current.items.find((record) => record.id === id && record.schoolId === schoolId);
      if (!item) throw new NotFoundException("Inventory item not found");
      if (item.quantityOnHand > 0) throw new BadRequestException("Record a stock-out or sale before deleting an item with stock on hand");
      if (current.movements.some((movement) => movement.schoolId === schoolId && movement.itemId === id)) {
        throw new BadRequestException("Items with movement history cannot be deleted");
      }
      return {
        next: { ...current, items: current.items.filter((record) => record.id !== id || record.schoolId !== schoolId) },
        result: { id },
      };
    });
  }

  async recordMovement(input: InventoryMovementInput, schoolId?: string) {
    this.validateMovement(input);
    return this.mutate((current) => {
      const index = current.items.findIndex((item) => item.id === input.itemId && item.schoolId === schoolId);
      if (index < 0) throw new BadRequestException("Select an inventory item from your school");
      const existing = current.items[index];
      if (input.type !== "Stock in" && input.quantity > existing.quantityOnHand) {
        throw new BadRequestException(`Only ${existing.quantityOnHand} ${existing.unit} are currently in stock`);
      }
      const quantity = this.toQuantity(input.quantity);
      const balanceAfter = this.toQuantity(existing.quantityOnHand + (input.type === "Stock in" ? quantity : -quantity));
      const receivedUnitCost = input.type === "Stock in" ? this.toMoney(input.unitCost ?? existing.unitCost) : existing.unitCost;
      const unitCost = input.type === "Stock in" && balanceAfter > 0
        ? this.toMoney(((existing.quantityOnHand * existing.unitCost) + (quantity * receivedUnitCost)) / balanceAfter)
        : existing.unitCost;
      const timestamp = new Date().toISOString();
      const item: InventoryItem = { ...existing, quantityOnHand: balanceAfter, unitCost, updatedAt: timestamp };
      const movement: InventoryMovement = {
        id: `MOV-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        itemId: item.id,
        itemName: item.name,
        sku: item.sku,
        type: input.type,
        quantity,
        unit: item.unit,
        unitCost: receivedUnitCost,
        buyer: input.type === "Sale" ? input.buyer?.trim() ?? "" : "",
        sellingPrice: input.type === "Sale" ? this.toMoney(input.sellingPrice ?? 0) : 0,
        salesTotal: input.type === "Sale" ? this.toMoney(quantity * (input.sellingPrice ?? 0)) : 0,
        isOpeningStock: false,
        balanceAfter,
        reference: input.reference?.trim() ?? "",
        notes: input.notes?.trim() ?? "",
        createdAt: timestamp,
      };
      const items = [...current.items];
      items[index] = item;
      return { next: { ...current, items, movements: [movement, ...current.movements] }, result: movement };
    });
  }

  private validateItem(input: InventoryItemInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Inventory item details are required");
    this.requireText(input.name, "Item name", 160);
    this.requireOptionalText(input.sku, "SKU", 50);
    this.requireText(input.category, "Category", 80);
    this.requireText(input.unit, "Unit", 30);
    this.validateQuantity(input.reorderLevel, "Reorder level", true);
    this.validateMoney(input.unitCost, "Unit cost");
    this.requireOptionalText(input.supplier, "Supplier", 120);
    this.requireOptionalText(input.storageLocation, "Storage location", 100);
    this.requireOptionalText(input.description, "Description", 500);
  }

  private validateMovement(input: InventoryMovementInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Stock movement details are required");
    if (typeof input.itemId !== "string" || !input.itemId.trim()) throw new BadRequestException("Select an inventory item");
    if (!movementTypes.includes(input.type)) throw new BadRequestException("Select stock in, stock out, or sale");
    this.validateQuantity(input.quantity, "Movement quantity");
    if (input.type === "Stock in") this.validateMoney(input.unitCost, "Unit cost");
    else if (input.unitCost !== undefined) this.validateMoney(input.unitCost, "Unit cost");
    if (input.type === "Sale") {
      this.requireText(input.buyer, "Buyer", 120);
      this.validateMoney(input.sellingPrice, "Selling price");
      if (!input.sellingPrice) throw new BadRequestException("Selling price must be greater than zero");
    }
    this.requireOptionalText(input.reference ?? "", "Reference", 100);
    this.requireOptionalText(input.notes ?? "", "Notes", 500);
  }

  private validateQuantity(value: unknown, label: string, allowZero = false) {
    if (typeof value !== "number" || !Number.isFinite(value)
      || value < (allowZero ? 0 : Number.EPSILON) || value > 100_000_000) {
      throw new BadRequestException(`${label} must be ${allowZero ? "zero or greater" : "greater than zero"} and no more than 100,000,000`);
    }
    if (Math.abs(value * 1000 - Math.round(value * 1000)) > 0.000001) {
      throw new BadRequestException(`${label} can have no more than three decimal places`);
    }
  }

  private validateMoney(value: unknown, label: string) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100_000_000) {
      throw new BadRequestException(`${label} must be between 0 and 100,000,000`);
    }
    if (Math.abs(value * 100 - Math.round(value * 100)) > 0.000001) {
      throw new BadRequestException(`${label} can have no more than two decimal places`);
    }
  }

  private requireText(value: unknown, label: string, maxLength: number) {
    if (typeof value !== "string" || !value.trim()) throw new BadRequestException(`${label} is required`);
    if (value.trim().length > maxLength) throw new BadRequestException(`${label} must be ${maxLength} characters or fewer`);
  }

  private requireOptionalText(value: unknown, label: string, maxLength: number) {
    if (typeof value !== "string" || value.trim().length > maxLength) {
      throw new BadRequestException(`${label} must be ${maxLength} characters or fewer`);
    }
  }

  private ensureUniqueSku(items: InventoryItem[], sku: string, schoolId?: string, exceptId?: string) {
    const normalized = normalizedSku(sku);
    if (normalized && items.some((item) => item.schoolId === schoolId && item.id !== exceptId && normalizedSku(item.sku) === normalized)) {
      throw new BadRequestException("An inventory item with this SKU already exists");
    }
  }

  private toQuantity(value: number) {
    return Math.round(value * 1000) / 1000;
  }

  private toMoney(value: number) {
    return Math.round(value * 100) / 100;
  }

  private async mutate<T>(change: (current: InventoryStore) => { next: InventoryStore; result: T }): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = change(this.store);
      await this.writeStore(next);
      this.store = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  private async writeStore(store: InventoryStore) {
    const temporaryFile = join(this.dataDirectory, `inventory-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
