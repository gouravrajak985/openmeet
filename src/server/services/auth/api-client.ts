import crypto from "crypto";
import { ApiClientDao } from "../../dao/api-client-dao";
import { apiKeyEncryption } from "./keyencryption";
import { IApiClient } from "../../types/auth.types";

export class ApiClientService {
  /**
   * Registers a new API Client.
   * Generates a secure API key and secret, encrypts the secret, and saves the client.
   * Returns the database client document and the unencrypted plaintext secret (only returned ONCE).
   */
  static async createApiClient(options: {
    name: string;
    allowedDomains?: string[];
    creator?: { id: string; name?: string; avatarUrl?: string };
    allowRecording?: boolean;
    allowTranscription?: boolean;
    rateLimit?: number;
    burstLimit?: number;
    dailyLimit?: number;
  }): Promise<{ client: IApiClient; plaintextSecret: string }> {
    const apiKey = `sm_live_${crypto.randomBytes(16).toString("hex")}`;
    const plaintextSecret = `sm_sec_${crypto.randomBytes(32).toString("base64url")}`;
    // Encrypt secret using KMS/GCM
    const encryptedSecret = await apiKeyEncryption.encrypt(plaintextSecret);
    const clientData: Partial<IApiClient> = {
      name: options.name,
      apiKey,
      currentSecret: encryptedSecret,
      currentSecretVersion: 1,
      allowedDomains: options.allowedDomains ?? [],
      allowRecording: options.allowRecording ?? false,
      allowTranscription: options.allowTranscription ?? false,
      status: "active",
      revoked: false,
      createdBy: options.creator?.id,
      createdByName: options.creator?.name,
      createdByAvatarUrl: options.creator?.avatarUrl,
    };
    if (options.rateLimit !== undefined) clientData.rateLimit = options.rateLimit;
    if (options.burstLimit !== undefined) clientData.burstLimit = options.burstLimit;
    if (options.dailyLimit !== undefined) clientData.dailyLimit = options.dailyLimit;
    const clientDoc = await ApiClientDao.createApiClient(clientData);
    return {
      client: clientDoc,
      plaintextSecret,
    };
  }

  /**
   * Lists the API clients created by a given platform user (dashboard self-service).
   */
  static async listClientsForUser(userId: string): Promise<IApiClient[]> {
    return await ApiClientDao.getApiClients({ createdBy: userId }, { sort: { createdAt: -1 } });
  }
  /**
   * Performs client secret rotation.
   * Moves the currentSecret to previousSecret and generates a new currentSecret.
   */
  static async rotateSecret(
    apiKey: string,
  ): Promise<{ client: IApiClient; newPlaintextSecret: string } | null> {
    const client = await ApiClientDao.getApiClient({ apiKey });
    if (!client || client.revoked) return null;
    const newPlaintextSecret = `sm_sec_${crypto.randomBytes(32).toString("base64url")}`;
    const newEncryptedSecret = await apiKeyEncryption.encrypt(newPlaintextSecret);
    const updateData: Partial<IApiClient> = {
      previousSecret: client.currentSecret,
      previousSecretVersion: client.currentSecretVersion,
      currentSecret: newEncryptedSecret,
      currentSecretVersion: client.currentSecretVersion + 1,
    };
    const updatedClient = await ApiClientDao.updateApiClient(client._id.toString(), updateData);
    if (!updatedClient) return null;
    return {
      client: updatedClient,
      newPlaintextSecret,
    };
  }
  /**
   * Retrieves an API client by their API key.
   */
  static async getClientByApiKey(apiKey: string): Promise<IApiClient | null> {
    return await ApiClientDao.getApiClient({ apiKey });
  }

  /**
   * Revokes an API client key immediately.
   */
  static async revokeClient(apiKey: string, reason?: string): Promise<boolean> {
    return await ApiClientDao.revokeApiClient(apiKey, reason);
  }
}
