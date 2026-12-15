import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateTransportAssignmentInput, TransportRouteInput, TransportService, TransportVehicleInput } from "./transport.service";

@Controller("transport")
@UseGuards(AuthGuard)
export class TransportController {
  constructor(private readonly transportService: TransportService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.transportService.findAll(request.user.schoolId);
  }

  @Post("vehicles")
  createVehicle(@Body() body: TransportVehicleInput, @Req() request: AuthenticatedRequest) {
    return this.transportService.createVehicle(body, request.user.schoolId);
  }

  @Patch("vehicles/:id")
  updateVehicle(@Param("id") id: string, @Body() body: TransportVehicleInput, @Req() request: AuthenticatedRequest) {
    return this.transportService.updateVehicle(id, body, request.user.schoolId);
  }

  @Delete("vehicles/:id")
  removeVehicle(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.transportService.removeVehicle(id, request.user.schoolId);
  }

  @Post("routes")
  createRoute(@Body() body: TransportRouteInput, @Req() request: AuthenticatedRequest) {
    return this.transportService.createRoute(body, request.user.schoolId);
  }

  @Patch("routes/:id")
  updateRoute(@Param("id") id: string, @Body() body: TransportRouteInput, @Req() request: AuthenticatedRequest) {
    return this.transportService.updateRoute(id, body, request.user.schoolId);
  }

  @Delete("routes/:id")
  removeRoute(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.transportService.removeRoute(id, request.user.schoolId);
  }

  @Post("assignments")
  createAssignment(@Body() body: CreateTransportAssignmentInput, @Req() request: AuthenticatedRequest) {
    return this.transportService.createAssignment(body, request.user.schoolId);
  }

  @Patch("assignments/:id/end")
  endAssignment(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.transportService.endAssignment(id, request.user.schoolId);
  }
}
