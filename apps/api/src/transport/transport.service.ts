import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { plural } from "../common/record-links";
import { FeesService, pickTransportFeeValidity } from "../fees/fees.service";
import { StudentsService } from "../students/students.service";

export type TransportVehicleStatus = "Active" | "Maintenance";
export type TransportRouteStatus = "Active" | "Inactive";

export type TransportVehicleInput = {
  vehicleNumber: string;
  vehicleType: string;
  capacity: number;
  driverName: string;
  driverPhone: string;
  attendantName: string;
  status: TransportVehicleStatus;
};

export type TransportRouteInput = {
  name: string;
  stops: string[];
  vehicleId: string;
  monthlyFee: number;
  status: TransportRouteStatus;
};

export type CreateTransportAssignmentInput = {
  routeId: string;
  studentId: string;
  pickupStop: string;
  dropStop: string;
  returnPickupStop: string;
  returnDropStop: string;
};

type TransportVehicle = TransportVehicleInput & {
  id: string;
  schoolId?: string;
  updatedAt: string;
};

type TransportRoute = TransportRouteInput & {
  id: string;
  schoolId?: string;
  updatedAt: string;
};

type TransportAssignment = Omit<CreateTransportAssignmentInput, "returnPickupStop" | "returnDropStop"> & {
  id: string;
  schoolId?: string;
  studentName: string;
  admissionNo: string;
  course: string;
  division: string;
  routeName: string;
  vehicleNumber: string;
  monthlyFee: number;
  returnPickupStop?: string;
  returnDropStop?: string;
  validFrom?: string;
  validTo?: string;
  assignedAt: string;
  endedAt: string | null;
};

type TransportStore = {
  vehicles: TransportVehicle[];
  routes: TransportRoute[];
  assignments: TransportAssignment[];
};

const emptyStore = (): TransportStore => ({ vehicles: [], routes: [], assignments: [] });
const vehicleStatuses: TransportVehicleStatus[] = ["Active", "Maintenance"];
const routeStatuses: TransportRouteStatus[] = ["Active", "Inactive"];

function isTransportVehicle(value: unknown): value is TransportVehicle {
  if (!value || typeof value !== "object") return false;
  const vehicle = value as Record<string, unknown>;
  return typeof vehicle.id === "string"
    && typeof vehicle.vehicleNumber === "string"
    && typeof vehicle.vehicleType === "string"
    && typeof vehicle.capacity === "number"
    && Number.isInteger(vehicle.capacity)
    && typeof vehicle.driverName === "string"
    && typeof vehicle.driverPhone === "string"
    && typeof vehicle.attendantName === "string"
    && vehicleStatuses.includes(vehicle.status as TransportVehicleStatus)
    && typeof vehicle.updatedAt === "string"
    && (vehicle.schoolId === undefined || typeof vehicle.schoolId === "string");
}

function isTransportRoute(value: unknown): value is TransportRoute {
  if (!value || typeof value !== "object") return false;
  const route = value as Record<string, unknown>;
  return typeof route.id === "string"
    && typeof route.name === "string"
    && Array.isArray(route.stops)
    && route.stops.every((stop) => typeof stop === "string")
    && typeof route.vehicleId === "string"
    && typeof route.monthlyFee === "number"
    && Number.isFinite(route.monthlyFee)
    && routeStatuses.includes(route.status as TransportRouteStatus)
    && typeof route.updatedAt === "string"
    && (route.schoolId === undefined || typeof route.schoolId === "string");
}

function isTransportAssignment(value: unknown): value is TransportAssignment {
  if (!value || typeof value !== "object") return false;
  const assignment = value as Record<string, unknown>;
  return typeof assignment.id === "string"
    && typeof assignment.routeId === "string"
    && typeof assignment.studentId === "string"
    && typeof assignment.pickupStop === "string"
    && typeof assignment.dropStop === "string"
    && (assignment.returnPickupStop === undefined || typeof assignment.returnPickupStop === "string")
    && (assignment.returnDropStop === undefined || typeof assignment.returnDropStop === "string")
    && typeof assignment.studentName === "string"
    && typeof assignment.admissionNo === "string"
    && typeof assignment.course === "string"
    && typeof assignment.division === "string"
    && typeof assignment.routeName === "string"
    && typeof assignment.vehicleNumber === "string"
    && typeof assignment.monthlyFee === "number"
    && Number.isFinite(assignment.monthlyFee)
    && (assignment.validFrom === undefined || typeof assignment.validFrom === "string")
    && (assignment.validTo === undefined || typeof assignment.validTo === "string")
    && typeof assignment.assignedAt === "string"
    && (assignment.endedAt === null || typeof assignment.endedAt === "string")
    && (assignment.schoolId === undefined || typeof assignment.schoolId === "string");
}

function normalizedVehicleNumber(value: string) {
  return value.trim().replace(/[\s-]/g, "").toUpperCase();
}

@Injectable()
export class TransportService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "transport.json");
  private store = emptyStore();
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly studentsService: StudentsService,
    private readonly feesService: FeesService,
  ) {}

  async onModuleInit() {
    this.studentsService.links.register({
      describe: (count) => plural(count, "transport seat record"),
      count: ({ schoolId, studentId }) => this.store.assignments.filter((assignment) => assignment.schoolId === schoolId && assignment.studentId === studentId).length,
    });
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!parsed || typeof parsed !== "object" || !("vehicles" in parsed) || !("routes" in parsed) || !("assignments" in parsed)) {
        throw new Error(`Transport data file has an invalid format: ${this.dataFile}`);
      }
      const data = parsed as Record<string, unknown>;
      if (!Array.isArray(data.vehicles) || !data.vehicles.every(isTransportVehicle)
        || !Array.isArray(data.routes) || !data.routes.every(isTransportRoute)
        || !Array.isArray(data.assignments) || !data.assignments.every(isTransportAssignment)) {
        throw new Error(`Transport data file has an invalid format: ${this.dataFile}`);
      }
      this.store = { vehicles: data.vehicles, routes: data.routes, assignments: data.assignments };
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.store = emptyStore();
        await this.writeStore(this.store);
        return;
      }
      throw error;
    }
  }

  async findAll(schoolId?: string) {
    const vehicles = this.store.vehicles.filter((vehicle) => vehicle.schoolId === schoolId);
    const routes = this.store.routes.filter((route) => route.schoolId === schoolId);
    const schoolAssignments = this.store.assignments.filter((assignment) => assignment.schoolId === schoolId);
    // One query for the paid transport fee periods of every student missing stored validity dates.
    const feeWindows = await this.feesService.getPaidTransportFeeWindows(
      schoolAssignments.filter((assignment) => !(assignment.validFrom && assignment.validTo)).map((assignment) => assignment.studentId),
      schoolId,
    );
    const assignments = schoolAssignments
      .sort((left, right) => right.assignedAt.localeCompare(left.assignedAt))
      .map((assignment) => {
        const validity = assignment.validFrom && assignment.validTo
          ? undefined
          : pickTransportFeeValidity(feeWindows.get(assignment.studentId), assignment.assignedAt.slice(0, 10));
        return {
          ...assignment,
          returnPickupStop: assignment.returnPickupStop ?? assignment.dropStop,
          returnDropStop: assignment.returnDropStop ?? assignment.pickupStop,
          ...validity,
        };
      });
    const activeAssignments = assignments.filter((assignment) => !assignment.endedAt);
    const routesByVehicle = new Map<string, Set<string>>();
    for (const route of routes) {
      if (!route.vehicleId) continue;
      const routeIds = routesByVehicle.get(route.vehicleId) ?? new Set<string>();
      routeIds.add(route.id);
      routesByVehicle.set(route.vehicleId, routeIds);
    }
    return {
      vehicles: vehicles.map((vehicle) => ({
        ...vehicle,
        assignedStudents: activeAssignments.filter((assignment) => routesByVehicle.get(vehicle.id)?.has(assignment.routeId)).length,
      })),
      routes: routes.map((route) => ({
        ...route,
        vehicleNumber: vehicles.find((vehicle) => vehicle.id === route.vehicleId)?.vehicleNumber ?? "",
        assignedStudents: activeAssignments.filter((assignment) => assignment.routeId === route.id).length,
      })),
      assignments,
    };
  }

  async createVehicle(input: TransportVehicleInput, schoolId?: string) {
    this.validateVehicle(input);
    return this.mutate((current) => {
      this.ensureUniqueVehicleNumber(current.vehicles, input.vehicleNumber, schoolId);
      const vehicle: TransportVehicle = {
        id: `VEH-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
        vehicleType: input.vehicleType.trim(),
        capacity: input.capacity,
        driverName: input.driverName.trim(),
        driverPhone: input.driverPhone.trim(),
        attendantName: input.attendantName.trim(),
        status: input.status,
        updatedAt: new Date().toISOString(),
      };
      return { next: { ...current, vehicles: [vehicle, ...current.vehicles] }, result: vehicle };
    });
  }

  async updateVehicle(id: string, input: TransportVehicleInput, schoolId?: string) {
    this.validateVehicle(input);
    return this.mutate((current) => {
      const index = current.vehicles.findIndex((vehicle) => vehicle.id === id && vehicle.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Vehicle not found");
      this.ensureUniqueVehicleNumber(current.vehicles, input.vehicleNumber, schoolId, id);
      const assignedStudents = this.activeStudentCountOnVehicle(current, id, schoolId);
      if (input.capacity < assignedStudents) {
        throw new BadRequestException(`Capacity cannot be less than the ${assignedStudents} students assigned to this vehicle`);
      }
      const vehicle: TransportVehicle = {
        ...current.vehicles[index],
        vehicleNumber: input.vehicleNumber.trim().toUpperCase(),
        vehicleType: input.vehicleType.trim(),
        capacity: input.capacity,
        driverName: input.driverName.trim(),
        driverPhone: input.driverPhone.trim(),
        attendantName: input.attendantName.trim(),
        status: input.status,
        updatedAt: new Date().toISOString(),
      };
      const vehicles = [...current.vehicles];
      vehicles[index] = vehicle;
      return { next: { ...current, vehicles }, result: vehicle };
    });
  }

  async removeVehicle(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const vehicle = current.vehicles.find((item) => item.id === id && item.schoolId === schoolId);
      if (!vehicle) throw new NotFoundException("Vehicle not found");
      if (current.routes.some((route) => route.schoolId === schoolId && route.vehicleId === id)) {
        throw new BadRequestException("Remove this vehicle from its routes before deleting it");
      }
      return {
        next: { ...current, vehicles: current.vehicles.filter((item) => item.id !== id || item.schoolId !== schoolId) },
        result: { id },
      };
    });
  }

  async createRoute(input: TransportRouteInput, schoolId?: string) {
    this.validateRoute(input);
    return this.mutate((current) => {
      this.requireVehicle(current, input.vehicleId, schoolId);
      const route: TransportRoute = {
        id: `RTE-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        name: input.name.trim(),
        stops: this.normalizedStops(input.stops),
        vehicleId: input.vehicleId.trim(),
        monthlyFee: this.toMoney(input.monthlyFee),
        status: input.status,
        updatedAt: new Date().toISOString(),
      };
      return { next: { ...current, routes: [route, ...current.routes] }, result: route };
    });
  }

  async updateRoute(id: string, input: TransportRouteInput, schoolId?: string) {
    this.validateRoute(input);
    return this.mutate((current) => {
      const index = current.routes.findIndex((route) => route.id === id && route.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Route not found");
      const existing = current.routes[index];
      const activeAssignments = current.assignments.filter((assignment) => assignment.schoolId === schoolId && assignment.routeId === id && !assignment.endedAt);
      if (activeAssignments.length && existing.vehicleId !== input.vehicleId.trim()) {
        throw new BadRequestException("End or reassign this route's active student assignments before changing its vehicle");
      }
      const stops = this.normalizedStops(input.stops);
      if (activeAssignments.some((assignment) => {
        const pickupIndex = stops.findIndex((stop) => this.sameStop(stop, assignment.pickupStop));
        const dropIndex = stops.findIndex((stop) => this.sameStop(stop, assignment.dropStop));
        const returnPickupIndex = stops.findIndex((stop) => this.sameStop(stop, assignment.returnPickupStop ?? assignment.dropStop));
        const returnDropIndex = stops.findIndex((stop) => this.sameStop(stop, assignment.returnDropStop ?? assignment.pickupStop));
        return pickupIndex < 0 || dropIndex < 0 || pickupIndex >= dropIndex
          || returnPickupIndex < 0 || returnDropIndex < 0 || returnPickupIndex <= returnDropIndex;
      })) {
        throw new BadRequestException("Keep all active students' outbound and return stops in their current route order");
      }
      this.requireVehicle(current, input.vehicleId, schoolId);
      const route: TransportRoute = {
        ...existing,
        name: input.name.trim(),
        stops,
        vehicleId: input.vehicleId.trim(),
        monthlyFee: this.toMoney(input.monthlyFee),
        status: input.status,
        updatedAt: new Date().toISOString(),
      };
      const routes = [...current.routes];
      routes[index] = route;
      return { next: { ...current, routes }, result: route };
    });
  }

  async removeRoute(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const route = current.routes.find((item) => item.id === id && item.schoolId === schoolId);
      if (!route) throw new NotFoundException("Route not found");
      if (current.assignments.some((assignment) => assignment.schoolId === schoolId && assignment.routeId === id && !assignment.endedAt)) {
        throw new BadRequestException("End all active student assignments before deleting this route");
      }
      return {
        next: { ...current, routes: current.routes.filter((item) => item.id !== id || item.schoolId !== schoolId) },
        result: { id },
      };
    });
  }

  async createAssignment(input: CreateTransportAssignmentInput, schoolId?: string) {
    this.validateAssignment(input);
    const student = await this.studentsService.findActiveById(input.studentId, schoolId);
    if (!student) throw new BadRequestException("Select an active student from your school");
    const assignmentDate = new Date().toISOString().slice(0, 10);
    const feeValidity = await this.feesService.getPaidTransportFeeValidity(student.id, assignmentDate, schoolId);
    return this.mutate((current) => {
      const route = current.routes.find((item) => item.id === input.routeId && item.schoolId === schoolId);
      if (!route) throw new BadRequestException("Select a route from your school");
      if (route.status !== "Active") throw new BadRequestException("Select an active route");
      const vehicle = current.vehicles.find((item) => item.id === route.vehicleId && item.schoolId === schoolId);
      if (!vehicle || vehicle.status !== "Active") throw new BadRequestException("Assign an active vehicle to this route first");
      if (!feeValidity) {
        throw new BadRequestException("A fully paid transportation fee valid today is required before assigning this student");
      }
      if (current.assignments.some((assignment) => assignment.schoolId === schoolId && assignment.studentId === student.id && !assignment.endedAt)) {
        throw new BadRequestException("This student already has an active transport assignment");
      }
      const pickupIndex = route.stops.findIndex((stop) => this.sameStop(stop, input.pickupStop));
      const dropIndex = route.stops.findIndex((stop) => this.sameStop(stop, input.dropStop));
      if (pickupIndex < 0 || dropIndex < 0 || pickupIndex >= dropIndex) {
        throw new BadRequestException("For house-to-school, choose a pickup stop before the school drop-off on this route");
      }
      const returnPickupIndex = route.stops.findIndex((stop) => this.sameStop(stop, input.returnPickupStop));
      const returnDropIndex = route.stops.findIndex((stop) => this.sameStop(stop, input.returnDropStop));
      if (returnPickupIndex < 0 || returnDropIndex < 0 || returnPickupIndex <= returnDropIndex) {
        throw new BadRequestException("For school-to-house, choose a pickup stop before the house drop-off on the reverse route");
      }
      const activeAssignments = current.assignments.filter((assignment) => assignment.schoolId === schoolId && !assignment.endedAt);
      const routeIdsOnVehicle = current.routes.filter((item) => item.schoolId === schoolId && item.vehicleId === vehicle.id).map((item) => item.id);
      const assignedStudents = activeAssignments.filter((assignment) => routeIdsOnVehicle.includes(assignment.routeId)).length;
      if (assignedStudents >= vehicle.capacity) throw new BadRequestException("This vehicle has reached its seating capacity");
      const assignment: TransportAssignment = {
        id: `TA-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        routeId: route.id,
        studentId: student.id,
        pickupStop: route.stops[pickupIndex],
        dropStop: route.stops[dropIndex],
        returnPickupStop: route.stops[returnPickupIndex],
        returnDropStop: route.stops[returnDropIndex],
        studentName: student.name,
        admissionNo: student.admissionNo,
        course: student.course,
        division: student.division,
        routeName: route.name,
        vehicleNumber: vehicle.vehicleNumber,
        monthlyFee: route.monthlyFee,
        ...feeValidity,
        assignedAt: new Date().toISOString(),
        endedAt: null,
      };
      return { next: { ...current, assignments: [assignment, ...current.assignments] }, result: assignment };
    });
  }

  async endAssignment(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const index = current.assignments.findIndex((assignment) => assignment.id === id && assignment.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Transport assignment not found");
      if (current.assignments[index].endedAt) throw new BadRequestException("This transport assignment has already ended");
      const assignment = { ...current.assignments[index], endedAt: new Date().toISOString() };
      const assignments = [...current.assignments];
      assignments[index] = assignment;
      return { next: { ...current, assignments }, result: assignment };
    });
  }

  private validateVehicle(input: TransportVehicleInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Vehicle details are required");
    this.requireText(input.vehicleNumber, "Vehicle registration number", 24);
    this.requireText(input.vehicleType, "Vehicle type", 40);
    this.requireText(input.driverName, "Driver name", 120);
    this.requireText(input.driverPhone, "Driver phone", 30);
    this.requireOptionalText(input.attendantName, "Attendant name", 120);
    if (!/^[+()\d.\-\s]{7,30}$/.test(input.driverPhone.trim()) || input.driverPhone.replace(/\D/g, "").length < 7) {
      throw new BadRequestException("Enter a valid driver phone number");
    }
    if (!vehicleStatuses.includes(input.status)) throw new BadRequestException("Select a valid vehicle status");
    if (typeof input.capacity !== "number" || !Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > 1000) {
      throw new BadRequestException("Vehicle capacity must be a whole number between 1 and 1,000");
    }
  }

  private validateRoute(input: TransportRouteInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Route details are required");
    this.requireText(input.name, "Route name", 100);
    if (!Array.isArray(input.stops) || input.stops.length < 2 || input.stops.length > 40) {
      throw new BadRequestException("Add between 2 and 40 ordered route stops");
    }
    input.stops.forEach((stop, index) => this.requireText(stop, `Stop ${index + 1}`, 100));
    const uniqueStops = new Set(input.stops.map((stop) => stop.trim().toLocaleLowerCase()));
    if (uniqueStops.size !== input.stops.length) throw new BadRequestException("Each stop on a route must be unique");
    if (typeof input.vehicleId !== "string" || input.vehicleId.length > 80) throw new BadRequestException("Vehicle selection is invalid");
    if (typeof input.monthlyFee !== "number" || !Number.isFinite(input.monthlyFee) || input.monthlyFee < 0 || input.monthlyFee > 10_000_000) {
      throw new BadRequestException("Monthly transport fee must be between 0 and 10,000,000");
    }
    if (Math.abs(input.monthlyFee * 100 - Math.round(input.monthlyFee * 100)) > 0.000001) {
      throw new BadRequestException("Monthly fee can have no more than two decimal places");
    }
    if (!routeStatuses.includes(input.status)) throw new BadRequestException("Select a valid route status");
  }

  private validateAssignment(input: CreateTransportAssignmentInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Student assignment details are required");
    if (typeof input.routeId !== "string" || !input.routeId.trim()) throw new BadRequestException("Select a route");
    if (typeof input.studentId !== "string" || !input.studentId.trim()) throw new BadRequestException("Select a student");
    this.requireText(input.pickupStop, "House-to-school pickup stop", 100);
    this.requireText(input.dropStop, "House-to-school drop-off stop", 100);
    this.requireText(input.returnPickupStop, "School-to-house pickup stop", 100);
    this.requireText(input.returnDropStop, "School-to-house drop-off stop", 100);
  }

  private requireVehicle(store: TransportStore, vehicleId: string, schoolId?: string) {
    if (!vehicleId) return;
    const vehicle = store.vehicles.find((item) => item.id === vehicleId && item.schoolId === schoolId);
    if (!vehicle) throw new BadRequestException("Select a vehicle from your school");
  }

  private activeStudentCountOnVehicle(store: TransportStore, vehicleId: string, schoolId?: string) {
    const routeIds = store.routes.filter((route) => route.schoolId === schoolId && route.vehicleId === vehicleId).map((route) => route.id);
    return store.assignments.filter((assignment) => assignment.schoolId === schoolId && !assignment.endedAt && routeIds.includes(assignment.routeId)).length;
  }

  private ensureUniqueVehicleNumber(vehicles: TransportVehicle[], vehicleNumber: string, schoolId?: string, exceptId?: string) {
    const normalized = normalizedVehicleNumber(vehicleNumber);
    if (vehicles.some((vehicle) => vehicle.schoolId === schoolId && vehicle.id !== exceptId && normalizedVehicleNumber(vehicle.vehicleNumber) === normalized)) {
      throw new BadRequestException("A vehicle with this registration number already exists");
    }
  }

  private normalizedStops(stops: string[]) {
    return stops.map((stop) => stop.trim());
  }

  private sameStop(left: string, right: string) {
    return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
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

  private toMoney(amount: number) {
    return Math.round(amount * 100) / 100;
  }

  private async mutate<T>(change: (current: TransportStore) => { next: TransportStore; result: T }): Promise<T> {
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

  private async writeStore(store: TransportStore) {
    const temporaryFile = join(this.dataDirectory, `transport-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
