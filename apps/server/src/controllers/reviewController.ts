import type { Request as ExpressRequest } from "express";
import {
  Body,
  Controller,
  Get,
  Patch,
  Path,
  Post,
  Request,
  Route,
  Security,
  SuccessResponse,
} from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import { AuthenticationError, NotFoundError } from "../middlewares/errorHandler.ts";
import { boardQueue, startBoardReview } from "../services/boardReviewService.ts";
import type {
  ReviewAssignmentDetail,
  ReviewAssignmentSummary,
  SaveReviewInput,
} from "../services/reviewService.ts";
import { reviewService } from "../services/reviewService.ts";

interface ReviewBody {
  scores: Array<{ criterionId: string; score: number }>;
  recommendation: "strong_yes" | "yes" | "unsure" | "no" | "strong_no" | null;
  confidence: "high" | "medium" | "low" | null;
  comments: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getScope(req: ExpressRequest, cycleId: string) {
  if (!UUID.test(cycleId)) throw new NotFoundError();
  const user = await getAcUserFromRequest(req);
  if (!user.id) throw new AuthenticationError();
  return { ability: await getAbilityFor(req, cycleId), userId: user.id };
}

/** The reviewer queue and the blinded review capture endpoints. */
@Route("cycles/{cycleId}/review/assignments")
export class ReviewController extends Controller {
  @Get("board/available")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async boardAvailable(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<{ applicationId: string; teamName: string; submittedAt: string }[]> {
    const { userId } = await getScope(req, cycleId);
    return boardQueue(userId, cycleId);
  }
  @Post("board/{applicationId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async startBoard(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() applicationId: string,
  ): Promise<{ assignmentId: string }> {
    if (!UUID.test(applicationId)) throw new NotFoundError();
    const { userId } = await getScope(req, cycleId);
    return startBoardReview(userId, cycleId, applicationId);
  }
  @Get()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listAssignments(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<ReviewAssignmentSummary[]> {
    const { ability, userId } = await getScope(req, cycleId);
    return await reviewService.listAssignments(ability, userId, cycleId);
  }

  /** The response includes peer reviews only when this review was submitted. */
  @Get("{assignmentId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async getAssignment(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() assignmentId: string,
  ): Promise<ReviewAssignmentDetail> {
    const { ability, userId } = await getScope(req, cycleId);
    return await reviewService.getAssignment(ability, assignmentId, userId, cycleId);
  }

  /** Save an autosaveable draft. A submitted review remains submitted on edit. */
  @Patch("{assignmentId}/draft")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async saveDraft(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() assignmentId: string,
    @Body() body: ReviewBody,
  ): Promise<ReviewAssignmentDetail> {
    const { ability, userId } = await getScope(req, cycleId);
    return await reviewService.saveDraft(
      ability,
      userId,
      assignmentId,
      cycleId,
      body as SaveReviewInput,
    );
  }

  /** Submit is distinct from autosave and is the action that unblinds peers. */
  @Post("{assignmentId}/submit")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async submitReview(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() assignmentId: string,
    @Body() body: ReviewBody,
  ): Promise<ReviewAssignmentDetail> {
    const { ability, userId } = await getScope(req, cycleId);
    return await reviewService.saveDraft(
      ability,
      userId,
      assignmentId,
      cycleId,
      body as SaveReviewInput,
      true,
    );
  }
}
