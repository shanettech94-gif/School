import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateInventoryItemInput, InventoryItemInput, InventoryMovementInput, InventoryService } from "./inventory.service";

@Controller("inventory")
@UseGuards(AuthGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.inventoryService.findAll(request.user.schoolId);
  }

  @Post("items")
  createItem(@Body() body: CreateInventoryItemInput, @Req() request: AuthenticatedRequest) {
    return this.inventoryService.createItem(body, request.user.schoolId);
  }

  @Patch("items/:id")
  updateItem(@Param("id") id: string, @Body() body: InventoryItemInput, @Req() request: AuthenticatedRequest) {
    return this.inventoryService.updateItem(id, body, request.user.schoolId);
  }

  @Delete("items/:id")
  removeItem(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.inventoryService.removeItem(id, request.user.schoolId);
  }

  @Post("movements")
  recordMovement(@Body() body: InventoryMovementInput, @Req() request: AuthenticatedRequest) {
    return this.inventoryService.recordMovement(body, request.user.schoolId);
  }
}
