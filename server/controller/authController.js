import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import prisma from '../db/db.js';
import { writeAuditEvent } from '../utils/auditLogger.js';
import { getSecurityPolicy, validatePasswordAgainstPolicy } from '../utils/securityPolicy.js';

const profileSelect = {
  id: true,
  name: true,
  username: true,
  email: true,
  phoneNumber: true,
  alternativePhone: true,
  role: true,
  activeRole: true,
  roles: true,
  department: true,
  position: true,
  qualification: true,
  registration: true,
  registrationNo: true,
  licenseNumber: true,
  employeeId: true,
  dateJoined: true,
  status: true,
  profileImage: true,
  createdAt: true,
  lastLogin: true,
  mustChangePassword: true,
};

const formatProfile = (user) => {
  if (!user) return null;
  return {
    ...user,
    _id: user.id,
  };
};

const verifyPasswordHash = async (plainTextPassword, storedHash) => {
  if (!plainTextPassword || !storedHash) return false;
  return bcrypt.compare(plainTextPassword, storedHash);
};

export const login = async (req, res) => {
  const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!identifier || !password) {
    return res.status(400).json({ success: false, message: 'Username/email and password are required.' });
  }

  if (!process.env.JWT_KEY) {
    console.error('JWT_KEY is not configured.');
    return res.status(500).json({ success: false, message: 'Authentication is not configured on the server.' });
  }

  try {
    const securityPolicy = await getSecurityPolicy();
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: identifier, mode: 'insensitive' } },
          { usernameNormalized: identifier.toLowerCase() },
          { email: identifier.toLowerCase() },
        ],
      },
    });

    if (!user) {
      await writeAuditEvent({
        req,
        action: 'AUTH_LOGIN_FAILED',
        result: 'failure',
        details: 'Credential verification failed.',
        entityType: 'authentication',
        actorName: 'Unknown user',
        actorRole: 'Unknown',
      });
      return res.status(401).json({
        success: false,
        code: 'AUTHENTICATION_FAILED',
        message: 'Authentication failed.',
      });
    }

    if (user.loginLockedUntil && new Date(user.loginLockedUntil) > new Date()) {
      await writeAuditEvent({
        req,
        action: 'AUTH_LOGIN_FAILED',
        result: 'failure',
        details: 'Sign-in was blocked by the account lockout policy.',
        entityType: 'authentication',
        entityId: user.id,
        actorName: 'Unknown user',
        actorRole: 'Unknown',
      });
      return res.status(423).json({
        success: false,
        message: `This account is temporarily locked after repeated failed attempts. Try again in ${securityPolicy.lockoutDurationMinutes} minutes.`,
      });
    }

    const passwordMatches = await verifyPasswordHash(password, user.password);
    if (!passwordMatches) {
      const nextAttempts = (user.failedLoginAttempts || 0) + 1;
      let lockedUntil = user.loginLockedUntil || null;
      let finalAttempts = nextAttempts;

      if (nextAttempts >= securityPolicy.maximumLoginAttempts) {
        finalAttempts = 0;
        lockedUntil = new Date(Date.now() + securityPolicy.lockoutDurationMinutes * 60 * 1000);
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: finalAttempts,
          loginLockedUntil: lockedUntil,
        },
      });

      await writeAuditEvent({
        req,
        action: 'AUTH_LOGIN_FAILED',
        result: 'failure',
        details: 'Credential verification failed.',
        entityType: 'authentication',
        entityId: user.id,
        actorName: 'Unknown user',
        actorRole: 'Unknown',
      });
      return res.status(401).json({
        success: false,
        code: 'AUTHENTICATION_FAILED',
        message: 'Authentication failed.',
      });
    }

    if (user.status !== 'Active') {
      await writeAuditEvent({
        req,
        action: 'AUTH_LOGIN_FAILED',
        result: 'failure',
        details: 'Sign-in was blocked because the account is inactive.',
        entityType: 'authentication',
        entityId: user.id,
        actorName: 'Unknown user',
        actorRole: 'Unknown',
      });
      return res.status(403).json({ success: false, message: 'This account is not active.' });
    }

    const now = new Date();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        loginLockedUntil: null,
        lastLogin: now,
      },
    });

    const token = jwt.sign(
      { _id: user.id, id: user.id, tokenVersion: user.tokenVersion || 0 },
      process.env.JWT_KEY,
      { expiresIn: `${securityPolicy.sessionTimeoutMinutes}m` }
    );

    const actorForAudit = { ...user, _id: user.id };
    await writeAuditEvent({
      req,
      actor: actorForAudit,
      action: 'AUTH_LOGIN_SUCCESS',
      details: 'User signed in successfully.',
      entityType: 'authentication',
      entityId: user.id,
    });

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: user.id,
        _id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        role: user.role,
        activeRole: user.activeRole,
        roles: Array.isArray(user.roles) ? user.roles : [],
        department: user.department,
        position: user.position,
        qualification: user.qualification || '',
        registration: user.registrationNo || user.registration || user.licenseNumber || '',
        registrationNo: user.registrationNo || user.registration || user.licenseNumber || '',
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    });
  } catch (error) {
    console.error('Login failed:', error);
    return res.status(500).json({ success: false, message: 'Unable to sign in right now.' });
  }
};

export const logout = async (req, res) => {
  try {
    const userId = req.user?.id ?? req.user?._id;
    await writeAuditEvent({
      req,
      action: 'AUTH_LOGOUT',
      details: 'User signed out.',
      entityType: 'authentication',
      entityId: userId,
    });
    return res.status(200).json({ success: true, message: 'Signed out.' });
  } catch (error) {
    console.error('Failed to record user sign-out:', error);
    return res.status(500).json({ success: false, message: 'Unable to record sign-out.' });
  }
};

export const getCurrentUser = async (req, res) => {
  try {
    const userId = req.user?.id ?? req.user?._id;
    const user = await prisma.user.findUnique({
      where: { id: String(userId) },
      select: profileSelect,
    });
    if (!user) return res.status(404).json({ success: false, message: 'User profile not found.' });
    return res.status(200).json({ success: true, data: formatProfile(user) });
  } catch (error) {
    console.error('Failed to load current user profile:', error);
    return res.status(500).json({ success: false, message: 'Unable to load user profile.' });
  }
};

export const updateCurrentUserProfile = async (req, res) => {
  const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';
  const qualificationProvided = typeof req.body?.qualification === 'string';
  const registrationProvided =
    typeof req.body?.registrationNo === 'string' || typeof req.body?.registration === 'string';
  const qualification = qualificationProvided ? req.body.qualification.trim() : '';
  const registrationNo =
    typeof req.body?.registrationNo === 'string'
      ? req.body.registrationNo.trim()
      : typeof req.body?.registration === 'string'
        ? req.body.registration.trim()
        : '';
  const profileImage = typeof req.body?.profileImage === 'string' ? req.body.profileImage : '';
  const imagePattern = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

  try {
    const userId = String(req.user?.id ?? req.user?._id ?? '');
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        profileImage: true,
      },
    });
    if (!user) return res.status(404).json({ success: false, message: 'User profile not found.' });

    if (
      phoneNumber.length > 30 ||
      (phoneNumber && !/^[+()\d\s-]{6,30}$/.test(phoneNumber)) ||
      qualification.length > 120 ||
      registrationNo.length > 120 ||
      profileImage.length > 700000 ||
      (profileImage && profileImage !== user.profileImage && !imagePattern.test(profileImage))
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Provide valid phone, qualification, registration, and a PNG, JPEG or WebP profile photo smaller than 500 KB.',
      });
    }

    const updateData = {
      phoneNumber,
      profileImage,
    };
    if (qualificationProvided) {
      updateData.qualification = qualification;
    }
    if (registrationProvided) {
      updateData.registration = registrationNo;
      updateData.registrationNo = registrationNo;
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: updateData,
      select: profileSelect,
    });

    await writeAuditEvent({
      req,
      action: 'AUTH_PROFILE_UPDATED',
      details: 'User updated their phone number, professional credentials, or profile photo.',
      entityType: 'user',
      entityId: user.id,
    });

    return res.status(200).json({
      success: true,
      data: formatProfile(updated),
      message: 'Profile changes saved.',
    });
  } catch (error) {
    console.error('Failed to update current user profile:', error);
    return res.status(500).json({ success: false, message: 'Unable to save profile changes.' });
  }
};

export const changeCurrentUserPassword = async (req, res) => {
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword) {
    return res.status(400).json({ success: false, message: 'Enter your current password.' });
  }

  try {
    const securityPolicy = await getSecurityPolicy();
    const passwordError = validatePasswordAgainstPolicy(newPassword, securityPolicy);
    if (passwordError) return res.status(400).json({ success: false, message: passwordError });

    const userId = String(req.user?.id ?? req.user?._id ?? '');
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        password: true,
        tokenVersion: true,
      },
    });

    if (!user || !(await verifyPasswordHash(currentPassword, user.password))) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }
    if (await verifyPasswordHash(newPassword, user.password)) {
      return res.status(400).json({
        success: false,
        message: 'Choose a new password different from your current password.',
      });
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 12);
    const updateResult = await prisma.user.updateMany({
      where: {
        id: user.id,
        password: user.password,
      },
      data: {
        password: hashedNewPassword,
        passwordChangedAt: new Date(),
        mustChangePassword: false,
        tokenVersion: (user.tokenVersion || 0) + 1,
      },
    });

    if (updateResult.count !== 1) {
      return res.status(409).json({
        success: false,
        message: 'Password changed in another session. Please sign in again and retry.',
      });
    }

    await writeAuditEvent({
      req,
      action: 'AUTH_PASSWORD_CHANGED',
      details: 'User changed their password.',
      entityType: 'authentication',
      entityId: user.id,
    });

    return res.status(200).json({
      success: true,
      message: 'Password changed. Sign in again with your new password.',
    });
  } catch (error) {
    console.error('Failed to change current user password:', error);
    return res.status(500).json({ success: false, message: 'Unable to change password.' });
  }
};