import { forSubject } from "@recruit/access-control";
import type { Request as ExpressRequest } from "express";
import { Body, Controller, Get, Patch, Path, Post, Request, Route, Security } from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor, assertCan } from "../lib/authorize.ts";
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import { committeeService } from "../services/committeeService.ts";
import {
  getRankings,
  changeRanking,
  validateReadTarget,
  type RankingResult,
} from "../services/rankingService.ts";

/**
 * Who is asking, and whether they may only read.
 *
 * Reading the comparison needs authority over the committee's reviews. Changing
 * the read target or saving a view also needs authority over its reviewers,
 * which the Director of ScottyLabs does not hold on every committee.
 */
async function scope(req: ExpressRequest, cycleId: string, teamId: string, change: boolean) {
  committeeService.validateCycleId(cycleId);
  committeeService.validateCycleId(teamId);
  const user = await getAcUserFromRequest(req);
  if (!user.id) throw new AuthenticationError();
  const ability = await getAbilityFor(req, cycleId);
  assertCan(ability, "readPeerReview", "Review", { teamId });
  if (change) assertCan(ability, "assign", "ReviewAssignment", { teamId });
  const editable = ability.can("assign", forSubject("ReviewAssignment", { teamId }) as never);
  return { cycleId, teamId, actor: user.id, editable };
}
@Route("cycles/{cycleId}/teams/{teamId}/rankings")
export class RankingController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async rankings(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<RankingResult & { editable: boolean }> {
    this.setHeader("Cache-Control", "private, no-store");
    const { editable, ...access } = await scope(req, cycleId, teamId, false);
    return { ...(await getRankings(access)), editable };
  }
  @Patch()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async setTarget(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Body() body: { requiredReads: number },
  ): Promise<{ ok: boolean }> {
    const access = await scope(req, cycleId, teamId, true);
    validateReadTarget(body.requiredReads);
    return changeRanking(access, body.requiredReads);
  }
  @Post("snapshots")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async saveRankings(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<{ ok: boolean }> {
    return changeRanking(await scope(req, cycleId, teamId, true));
  }
}
