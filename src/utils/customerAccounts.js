import { normalizeEmailAddress } from "./email.js";

const isRecord = (value) => (
  Boolean(value)
  && typeof value === "object"
  && !Array.isArray(value)
);

const getProfileTimestamp = (user) => {
  const value = user?.createdAt;
  const date = typeof value?.toDate === "function"
    ? value.toDate()
    : value instanceof Date
      ? value
      : typeof value === "string" || typeof value === "number"
        ? new Date(value)
        : null;

  return date instanceof Date && !Number.isNaN(date.getTime())
    ? date.getTime()
    : 0;
};

const hasValue = (value) => {
  if (typeof value === "string") return Boolean(value.trim());
  if (value === null || value === undefined) return false;
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value?.toDate === "function") {
    return getProfileTimestamp({ createdAt: value }) > 0;
  }
  if (Array.isArray(value)) return value.some(hasValue);
  if (isRecord(value)) return Object.values(value).some(hasValue);
  return true;
};

const getProfileName = (user) => [
  user.firstName,
  user.middleInitial,
  user.lastName,
  user.Name,
  user.name,
  user.fullName,
  user.displayName,
].some(hasValue);

const getProfileCompleteness = (user) => (
  (getProfileName(user) ? 4 : 0)
  + ([user.phoneNumber, user.phone].some(hasValue) ? 4 : 0)
  + (normalizeEmailAddress(user.email) ? 1 : 0)
  + (hasValue(user.deliveryAddress) ? 1 : 0)
  + (hasValue(user.photoURL) ? 1 : 0)
  + (getProfileTimestamp(user) > 0 ? 1 : 0)
);

const isCanonicalUserDocument = (user) => (
  typeof user.uid === "string"
  && typeof user.id === "string"
  && user.uid.trim() !== ""
  && user.id.trim() === user.uid.trim()
);

const compareProfiles = (firstUser, secondUser) => (
  Number(isCanonicalUserDocument(secondUser))
    - Number(isCanonicalUserDocument(firstUser))
  || getProfileCompleteness(secondUser) - getProfileCompleteness(firstUser)
  || getProfileTimestamp(secondUser) - getProfileTimestamp(firstUser)
  || String(firstUser.id || firstUser.uid || "").localeCompare(
    String(secondUser.id || secondUser.uid || ""),
  )
);

const mergeProfileValue = (key, preferredValue, fallbackValue) => {
  if (key !== "deliveryAddress") {
    return hasValue(preferredValue) ? preferredValue : fallbackValue;
  }

  if (!isRecord(preferredValue) || !isRecord(fallbackValue)) {
    return hasValue(preferredValue) ? preferredValue : fallbackValue;
  }

  const mergedAddress = { ...fallbackValue, ...preferredValue };
  Object.entries(fallbackValue).forEach(([addressKey, value]) => {
    if (!hasValue(preferredValue[addressKey]) && hasValue(value)) {
      mergedAddress[addressKey] = value;
    }
  });
  return mergedAddress;
};

const mergeProfileGroup = (profiles) => {
  const [canonical, ...duplicates] = [...profiles].sort(compareProfiles);
  const merged = { ...canonical };

  duplicates.forEach((duplicate) => {
    Object.entries(duplicate).forEach(([key, value]) => {
      if (key === "id" || key === "uid" || key === "email") return;
      merged[key] = mergeProfileValue(key, merged[key], value);
    });
  });

  const normalizedEmail = normalizeEmailAddress(canonical.email)
    || duplicates
      .map((profile) => normalizeEmailAddress(profile.email))
      .find(Boolean);
  if (normalizedEmail) merged.email = normalizedEmail;

  return merged;
};

export const deduplicateCustomerAccounts = (users) => {
  const records = Array.isArray(users)
    ? users.filter((user) => isRecord(user))
    : [];
  const parentIndexes = records.map((_, index) => index);
  const findRoot = (index) => {
    if (parentIndexes[index] !== index) {
      parentIndexes[index] = findRoot(parentIndexes[index]);
    }
    return parentIndexes[index];
  };
  const mergeRoots = (firstIndex, secondIndex) => {
    const firstRoot = findRoot(firstIndex);
    const secondRoot = findRoot(secondIndex);
    if (firstRoot !== secondRoot) parentIndexes[secondRoot] = firstRoot;
  };
  const firstRecordByIdentity = new Map();

  records.forEach((user, index) => {
    const uidKeys = [user.uid, user.id]
      .filter((uid) => typeof uid === "string" && uid.trim())
      .map((uid) => `uid:${uid.trim()}`);
    const normalizedEmail = normalizeEmailAddress(user.email);
    const identityKeys = [
      ...uidKeys,
      ...(normalizedEmail ? [`email:${normalizedEmail}`] : []),
    ];

    identityKeys.forEach((identityKey) => {
      const firstIndex = firstRecordByIdentity.get(identityKey);
      if (firstIndex === undefined) {
        firstRecordByIdentity.set(identityKey, index);
      } else {
        mergeRoots(index, firstIndex);
      }
    });
  });

  const profilesByRoot = new Map();
  records.forEach((user, index) => {
    const root = findRoot(index);
    const profiles = profilesByRoot.get(root) || [];
    profiles.push(user);
    profilesByRoot.set(root, profiles);
  });

  return Array.from(profilesByRoot.values(), mergeProfileGroup);
};
