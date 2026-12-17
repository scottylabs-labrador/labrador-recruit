import type { Request as ExpressRequest } from "express";
import { Body, Controller, Delete, Get, Path, Post, Request, Route, Security, SuccessResponse } from "tsoa";

import { getAcUserFromRequest } from "../lib/accessControl.ts";
import { BEARER_AUTH, OIDC_AUTH } from "../lib/authentication.ts";
import { getAbilityFor } from "../lib/authorize.ts";
import { AuthenticationError } from "../middlewares/errorHandler.ts";
import { invitationService } from "../services/invitationService.ts";

interface InvitationBody {
  email: string;
  cycleId: string;
  roles: string[];
  expiresInHours?: number;
}

interface BootstrapGrantBody {
  userId: string;
}

interface GrantBody {
  userId: string;
  role: string;
  teamId: string;
  cycleId: string;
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
  async bootstrapOrgAdmin(@Request() req: ExpressRequest, @Body() body: BootstrapGrantBody) {
    const id = await callerId(req);
    const result = await invitationService.bootstrapOrgAdmin(await getAbilityFor(req, null), id, body.userId);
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
  async issue(@Request() req: ExpressRequest, @Path() teamId: string, @Body() body: InvitationBody) {
    const result = await invitationService.issue(await getAbilityFor(req, body.cycleId), { ...body, teamId }, await callerId(req));
    this.setStatus(201);
    return result;
  }
}

@Route("grants")
export class GrantsController extends Controller {
  @Post()
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(201)
  async grant(@Request() req: ExpressRequest, @Body() body: GrantBody) {
    const result = await invitationService.grant(await getAbilityFor(req, body.cycleId), body, await callerId(req));
    this.setStatus(201);
    return result;
  }
}

@Route("invitations")
export class InvitationsController extends Controller {
  @Get("{token}")
  @SuccessResponse(200)
  async preview(@Path() token: string) {
    return await invitationService.preview(token);
  }

  @Post("{token}/accept")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(200)
  async accept(@Request() req: ExpressRequest, @Path() token: string) {
    return await invitationService.accept(token, await callerId(req));
  }
}

@Route("cycles")
export class InvitationManagementController extends Controller {
  @Delete("{cycleId}/invitations/{id}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async revokeInvitation(@Request() req: ExpressRequest, @Path() cycleId: string, @Path() id: string): Promise<void> {
    await invitationService.revokeInvitation(await getAbilityFor(req, cycleId), cycleId, id, await callerId(req));
    this.setStatus(204);
  }

  @Delete("{cycleId}/grants/{id}")
  @Security(OIDC_AUTH)
  @Security(BEARER_AUTH)
  @SuccessResponse(204)
  async revokeGrant(@Request() req: ExpressRequest, @Path() cycleId: string, @Path() id: string): Promise<void> {
    await invitationService.revokeGrant(await getAbilityFor(req, cycleId), cycleId, id, await callerId(req));
    this.setStatus(204);
  }
}
