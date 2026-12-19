import type { Request as ExpressRequest } from "express";
import { Body, Controller, Get, Patch, Path, Post, Request, Route, Security } from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor, assertCan } from "../lib/authorize.ts";
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import { committeeService } from "../services/committeeService.ts";
import {
  committeeBoard,
  saveDecision,
  releaseBoard,
  releaseAll,
  applicantResults,
  type ApplicantResult,
  type Outcome,
  type CommitteeBoard,
  type ReleaseBoard,
} from "../services/decisionService.ts";

async function actor(req: ExpressRequest) {
  const user = await getAcUserFromRequest(req);
  if (!user.id) throw new AuthenticationError();
  return user.id;
}
async function scope(
  req: ExpressRequest,
  cycleId: string,
  action: "read" | "update" | "release",
  teamId?: string,
) {
  committeeService.validateCycleId(cycleId);
  if (teamId !== undefined) committeeService.validateCycleId(teamId);
  const id = await actor(req);
  assertCan(await getAbilityFor(req, cycleId), action, "Decision", teamId ? { teamId } : {});
  return id;
}

@Route("cycles/{cycleId}/teams/{teamId}/decisions")
export class DecisionController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async getCommitteeDecisions(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<CommitteeBoard> {
    this.setHeader("Cache-Control", "private, no-store");
    return committeeBoard(cycleId, teamId, await scope(req, cycleId, "read", teamId));
  }
  @Patch("{applicationId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async changeDecision(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Path() applicationId: string,
    @Body() body: { outcome: Outcome; expected: Outcome },
  ): Promise<{ ok: boolean }> {
    committeeService.validateCycleId(applicationId);
    return saveDecision(
      cycleId,
      teamId,
      await scope(req, cycleId, "update", teamId),
      applicationId,
      body.outcome,
      body.expected,
    );
  }
}
@Route("cycles/{cycleId}/decisions")
export class ReleaseController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async getReleaseBoard(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<ReleaseBoard> {
    this.setHeader("Cache-Control", "private, no-store");
    await scope(req, cycleId, "release");
    return releaseBoard(cycleId);
  }
  @Post("release")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async releaseDecisions(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<{ ok: boolean }> {
    return releaseAll(cycleId, await scope(req, cycleId, "release"));
  }
}
@Route("me/decisions")
export class ApplicantResultsController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async getApplicantResults(@Request() req: ExpressRequest): Promise<ApplicantResult[]> {
    this.setHeader("Cache-Control", "private, no-store");
    return applicantResults(await actor(req));
  }
}
