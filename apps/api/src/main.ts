import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  // Web addresses allowed to call the API: WEB_ORIGINS (comma-separated), else WEB_URL, else the local dev server.
  const origins = (process.env.WEB_ORIGINS || process.env.WEB_URL || "http://localhost:5006")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  app.enableCors({ origin: origins });
  app.useBodyParser("json", { limit: "5mb" });
  app.useBodyParser("urlencoded", { extended: true, limit: "100kb" });
  app.setGlobalPrefix("api");

  const config = new DocumentBuilder()
    .setTitle("Nexalys Edu Core API")
    .setDescription("Nexalys Edu Core school management platform API")
    .setVersion("1.0")
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("docs", app, document);

  await app.listen(process.env.PORT ?? 3008);
}

bootstrap();
