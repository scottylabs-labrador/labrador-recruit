import type { Request as ExpressRequest } from "express";
import { Body, Controller, Path, Post, Request, Route, Security, SuccessResponse } from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import { AuthenticationError, NotFoundError } from "../middlewares/errorHandler.ts";
import { assignReviewer, type AssignReviewerInput } from "../services/assignmentService.ts";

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
