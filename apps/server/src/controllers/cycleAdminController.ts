import type { CycleStatus } from "@recruit/common";
import type { Request as ExpressRequest } from "express";
import {
  Body,
  Controller,
  Delete,
  Get,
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
import { AuthenticationError, InternalServerError } from "../middlewares/errorHandler.ts";
import type {
  CreateCycleInput,
  CreateOpeningInput,
  CreateTeamInput,
  Leader,
  CycleTransitionInput,
  OpeningTransitionInput,
} from "../services/cycleAdminService.ts";
import { cycleAdminService, validateId } from "../services/cycleAdminService.ts";
import {
  type CycleDeletionSummary,
  cycleDeletionService,
} from "../services/cycleDeletionService.ts";

interface CycleDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  status: CycleStatus;
  /** The test cycle, where everybody is made up. Only developers are ever sent it. */
  isSandbox: boolean;
  timeZone: string;
  opensAt: Date | null;
  closesAt: Date | null;
  maxCommitteesPerApplicant: number | null;
  requirePreferenceRanking: boolean;
  reviewOpensAt: Date | null;
  reviewClosesAt: Date | null;
  decisionsReleasedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

interface TeamDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  parentTeamId: string | null;
  active: boolean;
  displayOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

interface OpeningDto {
  id: string;
  cycleId: string;
  teamId: string;
  status: "draft" | "open" | "closed";
  opensAt: Date | null;
  closesAt: Date | null;
  applicationLimit: number | null;
  capacity: number | null;
  minimumReviews: number | null;
  createdAt: Date;
  updatedAt: Date;
}

interface AdminOpeningDto {
  openingId: string;
  teamId: string;
  teamSlug: string;
  teamName: string;
  status: "draft" | "open" | "closed";
  opensAt: string | null;
  closesAt: string | null;
  applicationLimit: number | null;
  capacity: number | null;
  minimumReviews: number | null;
  canManageRubric: boolean;
  canCreateForm: boolean;
  canManageApplicants: boolean;
  /** Reading without managing: the Director of ScottyLabs, on every committee. */
  canReadApplicants: boolean;
}

interface CycleTransitionDto {
  id: string;
  status: CycleStatus;
  updatedAt: string;
}
interface OpeningTransitionDto {
  openingId: string;
  status: "open" | "closed";
  updatedAt: string;
}

function requireCreated<T>(row: T | undefined, resource: string): T {
  if (row === undefined) {
    throw new InternalServerError(`The ${resource} was not returned after creation.`);
  }
  return row;
}

@Route("admin")
export class CycleAdminController extends Controller {
  @Get("cycles")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listCycles(@Request() req: ExpressRequest): Promise<CycleDto[]> {
    return await cycleAdminService.listCycles(await getAbilityFor(req, null));
  }

  @Post("cycles")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async createCycle(
    @Request() req: ExpressRequest,
    @Body() body: CreateCycleInput,
  ): Promise<CycleDto> {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    const result = requireCreated(
      await cycleAdminService.createCycle(await getAbilityFor(req, null), caller.id, body),
      "cycle",
    );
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
  ): Promise<CycleTransitionDto> {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    return await cycleAdminService.transitionCycle(
      await getAbilityFor(req, cycleId),
      caller.id,
      cycleId,
      body.status,
    );
  }

  /** Whether a cycle can be deleted, and what would go with it. */
  @Get("cycles/{cycleId}/deletion")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async cycleDeletion(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<CycleDeletionSummary> {
    validateId(cycleId);
    return await cycleDeletionService.preview(await getAbilityFor(req, cycleId), cycleId);
  }

  /** Delete a cycle nobody has started an application in. */
  @Delete("cycles/{cycleId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async deleteCycle(@Request() req: ExpressRequest, @Path() cycleId: string): Promise<void> {
    const caller = await getAcUserFromRequest(req);
    if (caller.id === "") throw new AuthenticationError();
    validateId(cycleId);
    await cycleDeletionService.remove(await getAbilityFor(req, cycleId), caller.id, cycleId);
    this.setStatus(204);
  }

  @Get("governance")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async governance(
    @Request() req: ExpressRequest,
  ): Promise<{ director: string; committees: { slug: string; name: string; andrewId: string }[] }> {
    return cycleAdminService.governance(await getAbilityFor(req, null));
  }

  @Get("scottylabs-director")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async directorOffice(@Request() req: ExpressRequest): Promise<{ andrewId: string }> {
    return cycleAdminService.directorOffice(await getAbilityFor(req, null));
  }
  @Post("scottylabs-director")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async appointDirector(
    @Request() req: ExpressRequest,
    @Body() body: { andrewId: string; previous: string },
  ): Promise<{ andrewId: string }> {
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return cycleAdminService.appointDirector(
      await getAbilityFor(req, null),
      caller.id,
      body.andrewId,
      body.previous,
    );
  }

  @Get("leadership")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async leadershipList(@Request() req: ExpressRequest): Promise<Leader[]> {
    return cycleAdminService.leadershipList(await getAbilityFor(req, null));
  }

  @Post("leadership")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async saveLeadership(
    @Request() req: ExpressRequest,
    @Body() body: { entries: Leader[] },
  ): Promise<{ count: number }> {
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return cycleAdminService.saveLeadership(
      await getAbilityFor(req, null),
      caller.id,
      body.entries,
    );
  }

  @Post("leadership/remove")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async removeLeader(
    @Request() req: ExpressRequest,
    @Body() body: { section: string; andrewId: string },
  ): Promise<{ removed: boolean }> {
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return cycleAdminService.removeLeader(
      await getAbilityFor(req, null),
      caller.id,
      body.section,
      body.andrewId,
    );
  }

  @Get("cycles/{cycleId}/teams/{teamId}/board-reviewers")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async boardReviewers(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() teamId: string,
  ): Promise<{ name: string; andrewId: string }[]> {
    return cycleAdminService.boardReviewers(await getAbilityFor(req, cycleId), teamId);
  }

  @Get("director-defaults")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async directorDefaults(
    @Request() req: ExpressRequest,
  ): Promise<{ teamId: string; andrewId: string }[]> {
    return cycleAdminService.directorDefaults(await getAbilityFor(req, null));
  }

  @Post("director-defaults")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async saveDirectorDefault(
    @Request() req: ExpressRequest,
    @Body() body: { teamId: string; andrewId: string },
  ): Promise<{ teamId: string; andrewId: string }> {
    const caller = await getAcUserFromRequest(req);
    if (!caller.id) throw new AuthenticationError();
    return cycleAdminService.saveDirectorDefault(
      await getAbilityFor(req, null),
      caller.id,
      body.teamId,
      body.andrewId,
    );
  }

  @Get("teams")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listTeams(@Request() req: ExpressRequest): Promise<TeamDto[]> {
    return await cycleAdminService.listTeams(await getAbilityFor(req, null));
  }

  @Post("teams")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async createTeam(
    @Request() req: ExpressRequest,
    @Body() body: CreateTeamInput,
  ): Promise<TeamDto> {
    const result = requireCreated(
      await cycleAdminService.createTeam(await getAbilityFor(req, null), body),
      "team",
    );
    this.setStatus(201);
    return result;
  }

  @Get("cycles/{cycleId}/openings")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async listAdminOpenings(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<AdminOpeningDto[]> {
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
  ): Promise<OpeningDto> {
    const result = requireCreated(
      await cycleAdminService.createOpening(await getAbilityFor(req, cycleId), cycleId, body),
      "opening",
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
  ): Promise<OpeningTransitionDto> {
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
