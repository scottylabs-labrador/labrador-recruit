import type { Request as ExpressRequest } from "express";
import { Controller, Get, Path, Query, Request, Route, Security, SuccessResponse } from "tsoa";

import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import {
  committeeService,
  type ApplicantRow,
  type StaffApplicationDetail,
} from "../services/committeeService.ts";

@Route("cycles")
export class CommitteeController extends Controller {
  @Get("{cycleId}/teams/{teamId}/applications")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listApplicants(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
    @Query() search?: string,
    @Query() status?: string,
    @Query() sort?: "submittedAt" | "reviewProgress",
    @Query() direction?: "asc" | "desc",
  ): Promise<ApplicantRow[]> {
    committeeService.validateCycleId(cycleId);
    return await committeeService.listApplicants(
      await getAbilityFor(req, cycleId),
      teamId,
      cycleId,
      {
        ...(search !== undefined ? { search } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(sort !== undefined ? { sort } : {}),
        ...(direction !== undefined ? { direction } : {}),
      },
    );
  }
}

@Route("applications")
export class StaffApplicationController extends Controller {
  @Get("{applicationId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async getApplication(
    @Request() req: ExpressRequest,
    @Path() applicationId: string,
  ): Promise<StaffApplicationDetail> {
    const cycleId = await committeeService.applicationCycleId(applicationId);
    return await committeeService.getApplication(
      await getAbilityFor(req, cycleId),
      applicationId,
      cycleId,
    );
  }
}
