import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Optional() options?: Prisma.PrismaClientOptions) {
    super({
      ...options,
      // Busy moments (e.g. several payments for the same fee at once) queue for a connection or row lock
      // instead of failing after Prisma's default 2 s wait.
      transactionOptions: { maxWait: 10_000, timeout: 20_000, ...options?.transactionOptions },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
