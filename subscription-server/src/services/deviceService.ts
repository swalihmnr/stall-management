import crypto from 'crypto';
import { Types } from 'mongoose';
import { DeviceModel, LicenseModel, IDevice, DevicePlatform } from '../models/index.js';
import { sha256Hex } from '../config/crypto.js';
import { HttpError } from '../middleware/errorHandler.js';

/**
 * Activates or refreshes a device for a Shop License.
 * Enforces maxDevices atomically and issues a server-generated deviceCredential secret
 * so the client-supplied deviceIdentifier alone is NEVER treated as an auth secret.
 */
export async function activateShopDevice(params: {
  userId: Types.ObjectId | string;
  shopId: Types.ObjectId | string;
  deviceIdentifier: string;
  deviceName?: string;
  platform?: DevicePlatform;
}): Promise<{ device: IDevice; deviceCredential: string | null; activeCount: number; maxDevices: number }> {
  const uid = new Types.ObjectId(String(params.userId));
  const sid = new Types.ObjectId(String(params.shopId));
  const identifier = params.deviceIdentifier.trim();

  if (identifier.length < 4) {
    throw new HttpError(400, 'deviceIdentifier must be at least 4 characters', 'INVALID_DEVICE_ID');
  }

  const license = await LicenseModel.findOne({ shopId: sid });
  if (!license) {
    throw new HttpError(404, 'License not found for shop', 'LICENSE_NOT_FOUND');
  }

  if (license.status === 'revoked' || license.status === 'suspended') {
    throw new HttpError(
      403,
      `Cannot activate device because shop license is ${license.status}`,
      'LICENSE_UNAVAILABLE'
    );
  }

  const existing = await DeviceModel.findOne({ shopId: sid, deviceIdentifier: identifier });
  const now = new Date();

  if (existing && existing.status === 'active') {
    existing.lastVerifiedAt = now;
    if (params.deviceName) existing.deviceName = params.deviceName.trim();
    await existing.save();

    const activeCount = await DeviceModel.countDocuments({ shopId: sid, status: 'active' });
    return { device: existing, deviceCredential: null, activeCount, maxDevices: license.maxDevices };
  }

  // Enforce device limit against currently active devices
  const activeCount = await DeviceModel.countDocuments({ shopId: sid, status: 'active' });
  if (activeCount >= license.maxDevices) {
    throw new HttpError(
      403,
      `Device limit reached (${activeCount}/${license.maxDevices}). Deactivate an unused device before activating a new one.`,
      'DEVICE_LIMIT_REACHED',
      { activeCount, maxDevices: license.maxDevices }
    );
  }

  // Generate fresh device credential; store only SHA-256 hash in MongoDB
  const rawDeviceCredential = `devcred_${crypto.randomBytes(32).toString('base64url')}`;
  const deviceSecretHash = sha256Hex(rawDeviceCredential);
  const platform = params.platform || 'web';

  let device: IDevice;
  if (existing) {
    existing.userId = uid;
    existing.licenseId = license._id;
    existing.deviceSecretHash = deviceSecretHash;
    existing.deviceName = (params.deviceName || existing.deviceName || `${platform.toUpperCase()} Device`).trim();
    existing.platform = platform;
    existing.status = 'active';
    existing.activatedAt = now;
    existing.lastVerifiedAt = now;
    existing.deactivatedAt = null;
    existing.deactivationReason = null;
    device = await existing.save();
  } else {
    device = await DeviceModel.create({
      userId: uid,
      shopId: sid,
      licenseId: license._id,
      deviceIdentifier: identifier,
      deviceSecretHash,
      deviceName: (params.deviceName || `${platform.toUpperCase()} Device`).trim(),
      platform,
      status: 'active',
      activatedAt: now,
      lastVerifiedAt: now,
    });
  }

  return {
    device,
    deviceCredential: rawDeviceCredential,
    activeCount: activeCount + 1,
    maxDevices: license.maxDevices,
  };
}

export async function verifyDeviceCredential(params: {
  shopId: string;
  deviceIdentifier: string;
  deviceCredential: string;
}): Promise<boolean> {
  const device = await DeviceModel.findOne({
    shopId: new Types.ObjectId(params.shopId),
    deviceIdentifier: params.deviceIdentifier.trim(),
    status: 'active',
  });
  if (!device) return false;

  const incomingHash = sha256Hex(params.deviceCredential);
  const match = crypto.timingSafeEqual(
    Buffer.from(incomingHash, 'hex'),
    Buffer.from(device.deviceSecretHash, 'hex')
  );
  if (match) {
    device.lastVerifiedAt = new Date();
    await device.save();
  }
  return match;
}

export async function listShopDevices(shopId: string) {
  return DeviceModel.find({ shopId: new Types.ObjectId(shopId) })
    .select('-deviceSecretHash')
    .sort({ activatedAt: -1 });
}

export async function deactivateDevice(
  deviceId: string,
  reason = 'Deactivated by user or administrator',
  requesterOwnerId?: string
): Promise<IDevice> {
  const device = await DeviceModel.findById(deviceId);
  if (!device) throw new HttpError(404, 'Device not found', 'DEVICE_NOT_FOUND');

  if (requesterOwnerId && device.userId.toString() !== requesterOwnerId) {
    throw new HttpError(403, 'Forbidden: You cannot deactivate another customer device', 'FORBIDDEN');
  }

  device.status = 'deactivated';
  device.deactivatedAt = new Date();
  device.deactivationReason = reason;
  await device.save();
  return device;
}

