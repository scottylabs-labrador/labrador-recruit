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
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import { validateId } from "../services/cycleAdminService.ts";
import { type DeveloperRow, developerService } from "../services/developerService.ts";
import { invitationService } from "../services/invitationService.ts";

export interface InvitationBody {
  email: string;
  cycleId: string;
  roles: string[];
  expiresInHours?: number;
}

export interface BootstrapGrantBody {
  userId: string;
}

export interface GrantBody {
  userId: string;
  role: string;
  teamId: string;
  cycleId: string;
  /** Ends the access by itself, 1 to 72 hours from now. Left out, it does not expire. */
  expiresInHours?: number;
}

export interface BootstrapGrantResponse {
  grantId: string;
  role: "org_admin";
}

export interface IssuedInvitationResponse {
  invitationId: string;
  token: string;
  expiresAt: string;
}

export interface GrantResponse {
  grantId: string;
  role: string;
}

export interface InvitationPreviewResponse {
  email: string;
  teamName: string | null;
  inviterName: string;
  roles: string[];
  expiresAt: string;
}

export interface InvitationAcceptedResponse {
  accepted: true;
  roles: string[];
}

async function callerId(req: ExpressRequest): Promise<string> {
  const caller = await getAcUserFromRequest(req);
  if (caller.id === "") throw new AuthenticationError();
  return caller.id;
}

@Route("admin/bootstrap")
export class BootstrapController extends Controller {
  @Post("org-admin")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async bootstrapOrgAdmin(
    @Request() req: ExpressRequest,
    @Body() body: BootstrapGrantBody,
  ): Promise<BootstrapGrantResponse> {
    const id = await callerId(req);
    const result = await invitationService.bootstrapOrgAdmin(
      await getAbilityFor(req, null),
      id,
      body.userId,
    );
    this.setStatus(201);
    return result;
  }
}

@Route("teams")
export class TeamInvitationsController extends Controller {
  @Post("{teamId}/invitations")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async issue(
    @Request() req: ExpressRequest,
    @Path() teamId: string,
    @Body() body: InvitationBody,
  ): Promise<IssuedInvitationResponse> {
    const result = await invitationService.issue(
      await getAbilityFor(req, body.cycleId),
      { ...body, teamId },
      await callerId(req),
    );
    this.setStatus(201);
    return result;
  }
}

export interface DirectorPerson {
  id: string;
  name: string;
}
export interface DirectorRow extends DirectorPerson {
  teamId: string;
}
@Route("grants")
export class GrantsController extends Controller {
  @Post("directors/lookup")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async lookupDirector(
    @Request() req: ExpressRequest,
    @Body() body: { cycleId: string; teamId: string; query: string },
  ): Promise<DirectorPerson[]> {
    return invitationService.lookupDirector(await getAbilityFor(req, body.cycleId), body);
  }
  @Get("directors/{cycleId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async listDirectors(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
  ): Promise<DirectorRow[]> {
    return invitationService.listDirectors(await getAbilityFor(req, cycleId), cycleId);
  }

  /** Who holds developer access, and until when. */
  @Get("developers")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  async listDevelopers(@Request() req: ExpressRequest): Promise<DeveloperRow[]> {
    return developerService.list(await getAbilityFor(req, null));
  }

  /** Give somebody developer access until a date. The Director of ScottyLabs only. */
  @Post("developers")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async addDeveloper(
    @Request() req: ExpressRequest,
    @Body() body: { andrewId: string; expiresAt: string },
  ): Promise<GrantResponse> {
    const result = await developerService.issue(
      await getAbilityFor(req, null),
      await callerId(req),
      body.andrewId,
      body.expiresAt,
    );
    this.setStatus(201);
    return result;
  }

  @Delete("developers/{grantId}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async removeDeveloper(@Request() req: ExpressRequest, @Path() grantId: string): Promise<void> {
    validateId(grantId);
    await developerService.revoke(await getAbilityFor(req, null), await callerId(req), grantId);
    this.setStatus(204);
  }

  @Post()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async grant(@Request() req: ExpressRequest, @Body() body: GrantBody): Promise<GrantResponse> {
    const result = await invitationService.grant(
      await getAbilityFor(req, body.cycleId),
      body,
      await callerId(req),
    );
    this.setStatus(201);
    return result;
  }
}

@Route("invitations")
export class InvitationsController extends Controller {
  @Get("{token}")
  @SuccessResponse(200)
  async preview(@Path() token: string): Promise<InvitationPreviewResponse> {
    return await invitationService.preview(token);
  }

  @Post("{token}/accept")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async accept(
    @Request() req: ExpressRequest,
    @Path() token: string,
  ): Promise<InvitationAcceptedResponse> {
    return await invitationService.accept(token, await callerId(req));
  }
}

@Route("cycles")
export class InvitationManagementController extends Controller {
  @Delete("{cycleId}/invitations/{id}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async revokeInvitation(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() id: string,
  ): Promise<void> {
    await invitationService.revokeInvitation(
      await getAbilityFor(req, cycleId),
      cycleId,
      id,
      await callerId(req),
    );
    this.setStatus(204);
  }

  @Delete("{cycleId}/grants/{id}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async revokeGrant(
    @Request() req: ExpressRequest,
    @Path() cycleId: string,
    @Path() id: string,
  ): Promise<void> {
    await invitationService.revokeGrant(
      await getAbilityFor(req, cycleId),
      cycleId,
      id,
      await callerId(req),
    );
    this.setStatus(204);
  }
}
