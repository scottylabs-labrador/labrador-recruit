import type { Request as ExpressRequest } from "express";
import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Put,
  Request,
  Route,
  Security,
  SuccessResponse,
} from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import {
  sandboxService,
  type SandboxState,
  type SandboxViewInput,
} from "../services/sandboxService.ts";

interface ResetBody {
  /** Where the new test cycle starts. */
  stage: "before" | "open" | "reviewing";
}

interface DateBody {
  /** The date and time it should be in the test cycle, or null for the real one. */
  date: string | null;
}

/**
 * The caller, with the rules that hold outside any cycle.
 *
 * Those keep the test cycle's own controls while a view has replaced everything
 * else, which is what makes a view something a developer can always leave.
 */
async function scope(req: ExpressRequest) {
  const { id } = await getAcUserFromRequest(req);
  if (id === "") throw new AuthenticationError();
  return [await getAbilityFor(req, null), id] as const;
}

/** The test cycle, for people with developer access. Everybody else gets a 404. See ADR 0014. */
@Route("sandbox")
export class SandboxController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async getSandbox(@Request() req: ExpressRequest): Promise<SandboxState> {
    return await sandboxService.read(...(await scope(req)));
  }

  /** Makes the test cycle, replacing the one there is. */
  @Post("reset")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async resetSandbox(
    @Request() req: ExpressRequest,
    @Body() body: ResetBody,
  ): Promise<SandboxState> {
    return await sandboxService.reset(...(await scope(req)), body.stage);
  }

  @Delete()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async deleteSandbox(@Request() req: ExpressRequest): Promise<void> {
    await sandboxService.remove(...(await scope(req)));
    this.setStatus(204);
  }

  @Put("date")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async setSandboxDate(
    @Request() req: ExpressRequest,
    @Body() body: DateBody,
  ): Promise<SandboxState> {
    return await sandboxService.setDate(...(await scope(req)), body.date);
  }

  /** Sees the test cycle as one role. It replaces the caller's own access until they stop. */
  @Put("view")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async startSandboxView(
    @Request() req: ExpressRequest,
    @Body() body: SandboxViewInput,
  ): Promise<SandboxState> {
    return await sandboxService.startView(...(await scope(req)), body);
  }

  @Delete("view")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async stopSandboxView(@Request() req: ExpressRequest): Promise<void> {
    await sandboxService.stopView(...(await scope(req)));
    this.setStatus(204);
  }
}
