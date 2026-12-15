import { Body, Controller, Post, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("login")
  login(@Body() body: { email?: unknown; password?: unknown }) {
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw new UnauthorizedException("Enter your administrator email and password");
    }
    return this.authService.login(body.email, body.password);
  }
}
