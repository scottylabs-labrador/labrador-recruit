import type { Request as ExpressRequest } from "express";
import { Body, Controller, Get, Path, Post, Request, Route, Security, SuccessResponse } from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import type {
  CreateCycleInput,
  CreateOpeningInput,
  CreateTeamInput,
  CycleTransitionInput,
  OpeningTransitionInput,
} from "../services/cycleAdminService.ts";
import { cycleAdminService } from "../services/cycleAdminService.ts";

@Route("admin")
export class CycleAdminController extends Controller {
  @Get("cycles")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listCycles(@Request() req: ExpressRequest) {
    return await cycleAdminService.listCycles(await getAbilityFor(req, null));
  }

  @Post("cycles")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async createCycle(@Request() req: ExpressRequest, @Body() body: CreateCycleInput) {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    const result = await cycleAdminService.createCycle(await getAbilityFor(req, null), caller.id, body);
    this.setStatus(201);
    return result;
  }

  @Post("cycles/{cycleId}/transition")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async transitionCycle(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Body() body: CycleTransitionInput,
  ) {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    return await cycleAdminService.transitionCycle(
      await getAbilityFor(req, cycleId),
      caller.id,
      cycleId,
      body.status,
    );
  }

  @Get("teams")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listTeams(@Request() req: ExpressRequest) {
    return await cycleAdminService.listTeams(await getAbilityFor(req, null));
  }

  @Post("teams")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async createTeam(@Request() req: ExpressRequest, @Body() body: CreateTeamInput) {
    const result = await cycleAdminService.createTeam(await getAbilityFor(req, null), body);
    this.setStatus(201);
    return result;
  }

  @Get("cycles/{cycleId}/openings")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listOpenings(@Request() req: ExpressRequest, @Path() cycleId: string) {
    return await cycleAdminService.listOpenings(await getAbilityFor(req, cycleId), cycleId);
  }

  @Post("cycles/{cycleId}/openings")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async createOpening(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Body() body: CreateOpeningInput,
  ) {
    const result = await cycleAdminService.createOpening(
      await getAbilityFor(req, cycleId),
      cycleId,
      body,
    );
    this.setStatus(201);
    return result;
  }

  @Post("cycles/{cycleId}/openings/{openingId}/transition")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async transitionOpening(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() openingId: string,
    @Body() body: OpeningTransitionInput,
  ) {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    return await cycleAdminService.transitionOpening(
      await getAbilityFor(req, cycleId),
      caller.id,
      cycleId,
      openingId,
      body.status,
    );
  }
}
