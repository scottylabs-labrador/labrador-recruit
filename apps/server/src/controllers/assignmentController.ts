import type { Request as ExpressRequest } from "express";
import {
  Body,
  Controller,
  Get,
  Path,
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
import { AuthenticationError, NotFoundError } from "../middlewares/errorHandler.ts";
import { assignReviewer, type AssignReviewerInput } from "../services/assignmentService.ts";
import {
  distributeReviews,
  type DistributionInput,
  type DistributionResult,
} from "../services/distributionService.ts";
import {
  type MatchingSettings,
  type MatchingView,
  readMatching,
  saveMatching,
} from "../services/matchingPolicyService.ts";
import {
  publishTeamRubric,
  readTeamRubric,
  type TeamRubric,
} from "../services/teamRubricService.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Route("cycles/{cycleId}/teams/{teamId}/applications/{applicationId}/reviewers")
export class AssignmentController extends Controller {
  @Post()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async createAssignment(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Path() applicationId: string,
    @Body() body: AssignReviewerInput,
  ): Promise<{ assignmentId: string }> {
    if (![cycleId, teamId, applicationId].every((id) => UUID.test(id))) throw new NotFoundError();
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return await assignReviewer(
      await getAbilityFor(req, cycleId),
      caller.id,
      cycleId,
      teamId,
      applicationId,
      body,
    );
  }
}

@Route("cycles/{cycleId}/teams/{teamId}/rubric")
export class TeamRubricController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async readOpeningRubric(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<TeamRubric> {
    if (!UUID.test(teamId) || !UUID.test(cycleId)) throw new NotFoundError();
    return readTeamRubric(await getAbilityFor(req, cycleId), cycleId, teamId);
  }
  @Post()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async publishOpeningRubric(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Body() body: TeamRubric,
  ): Promise<TeamRubric> {
    if (!UUID.test(teamId) || !UUID.test(cycleId)) throw new NotFoundError();
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return publishTeamRubric(await getAbilityFor(req, cycleId), caller.id, cycleId, teamId, body);
  }
}

/** How a committee's director matches reviewers to applications. See ADR 0012. */
@Route("cycles/{cycleId}/teams/{teamId}/matching")
export class MatchingController extends Controller {
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async readMatchingSettings(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<MatchingView> {
    return readMatching(await matchingScope(req, cycleId, teamId));
  }

  @Put()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async saveMatchingSettings(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Body() body: MatchingSettings,
  ): Promise<MatchingView> {
    return saveMatching(await matchingScope(req, cycleId, teamId), body);
  }
}

async function matchingScope(req: ExpressRequest, cycleId: string, teamId: string) {
  if (!UUID.test(teamId) || !UUID.test(cycleId)) throw new NotFoundError();
  const caller = await getAcUserFromRequest(req);
  if (!caller.id) throw new AuthenticationError();
  return { ability: await getAbilityFor(req, cycleId), actorId: caller.id, cycleId, teamId };
}

@Route("cycles/{cycleId}/teams/{teamId}/distribution")
export class DistributionController extends Controller {
  @Post()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async distributeCommitteeReviews(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Body() body: DistributionInput,
  ): Promise<DistributionResult> {
    if (!UUID.test(teamId) || !UUID.test(cycleId)) throw new NotFoundError();
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return distributeReviews(await getAbilityFor(req, cycleId), caller.id, cycleId, teamId, body);
  }
}
