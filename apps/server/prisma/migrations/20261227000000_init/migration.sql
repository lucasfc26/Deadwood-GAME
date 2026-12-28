-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" VARCHAR(20),
    "usernameKey" VARCHAR(20),
    "displayName" VARCHAR(20) NOT NULL,
    "passwordHash" TEXT,
    "isGuest" BOOLEAN NOT NULL DEFAULT false,
    "platformId" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerProfile" (
    "userId" UUID NOT NULL,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "dollars" INTEGER NOT NULL DEFAULT 0,
    "appearance" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PlayerInventory" (
    "userId" UUID NOT NULL,
    "cosmeticId" VARCHAR(40) NOT NULL,
    "pricePaid" INTEGER NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerInventory_pkey" PRIMARY KEY ("userId","cosmeticId")
);

-- CreateTable
CREATE TABLE "Cosmetic" (
    "id" VARCHAR(40) NOT NULL,
    "slot" VARCHAR(20) NOT NULL,
    "rarity" VARCHAR(20) NOT NULL,
    "price" INTEGER NOT NULL,
    "minLevel" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Cosmetic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Faction" (
    "id" VARCHAR(20) NOT NULL,

    CONSTRAINT "Faction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" VARCHAR(40) NOT NULL,
    "factionId" VARCHAR(20) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Achievement" (
    "id" VARCHAR(60) NOT NULL,
    "goal" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Achievement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerAchievement" (
    "userId" UUID NOT NULL,
    "achievementId" VARCHAR(60) NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "unlockedAt" TIMESTAMP(3),

    CONSTRAINT "PlayerAchievement_pkey" PRIMARY KEY ("userId","achievementId")
);

-- CreateTable
CREATE TABLE "PlayerChallenge" (
    "userId" UUID NOT NULL,
    "challengeId" VARCHAR(60) NOT NULL,
    "period" VARCHAR(12) NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "done" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PlayerChallenge_pkey" PRIMARY KEY ("userId","period","challengeId")
);

-- CreateTable
CREATE TABLE "PlayerStatistics" (
    "userId" UUID NOT NULL,
    "roleId" VARCHAR(40) NOT NULL,
    "matches" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "survived" INTEGER NOT NULL DEFAULT 0,
    "daysSurvived" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlayerStatistics_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "roomCode" VARCHAR(5) NOT NULL,
    "roomName" VARCHAR(32) NOT NULL,
    "mode" VARCHAR(20) NOT NULL,
    "settings" JSONB NOT NULL,
    "townName" VARCHAR(80) NOT NULL,
    "townSeed" VARCHAR(80) NOT NULL,
    "secretSeed" VARCHAR(80) NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "winnerFactions" TEXT[],
    "reason" JSONB NOT NULL,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchPlayer" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "userId" UUID,
    "seat" INTEGER NOT NULL,
    "name" VARCHAR(20) NOT NULL,
    "appearance" JSONB NOT NULL,
    "survived" BOOLEAN NOT NULL,
    "won" BOOLEAN NOT NULL,
    "days" INTEGER NOT NULL,
    "dollars" INTEGER NOT NULL,
    "xp" INTEGER NOT NULL,
    "objectives" JSONB NOT NULL,
    "breakdown" JSONB NOT NULL,

    CONSTRAINT "MatchPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchRole" (
    "matchPlayerId" UUID NOT NULL,
    "roleId" VARCHAR(40) NOT NULL,

    CONSTRAINT "MatchRole_pkey" PRIMARY KEY ("matchPlayerId")
);

-- CreateTable
CREATE TABLE "MatchStatistics" (
    "matchId" UUID NOT NULL,
    "durationSec" INTEGER NOT NULL,
    "rounds" INTEGER NOT NULL,
    "playerCount" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,
    "evidenceCount" INTEGER NOT NULL,
    "counters" JSONB NOT NULL,

    CONSTRAINT "MatchStatistics_pkey" PRIMARY KEY ("matchId")
);

-- CreateTable
CREATE TABLE "GameEvent" (
    "id" BIGSERIAL NOT NULL,
    "matchId" UUID NOT NULL,
    "t" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "phase" VARCHAR(20) NOT NULL,
    "clock" VARCHAR(10) NOT NULL,
    "importance" INTEGER NOT NULL,
    "text" JSONB NOT NULL,
    "actors" TEXT[],
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "GameEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Evidence" (
    "id" BIGSERIAL NOT NULL,
    "matchId" UUID NOT NULL,
    "evidenceId" VARCHAR(64) NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "round" INTEGER NOT NULL,
    "clock" VARCHAR(10) NOT NULL,
    "placeName" VARCHAR(80) NOT NULL,
    "reliability" DOUBLE PRECISION NOT NULL,
    "origin" JSONB NOT NULL,
    "text" JSONB NOT NULL,
    "holders" TEXT[],

    CONSTRAINT "Evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchAudit" (
    "id" BIGSERIAL NOT NULL,
    "matchId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "t" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "actor" VARCHAR(64),
    "target" VARCHAR(64),
    "data" JSONB NOT NULL,

    CONSTRAINT "MatchAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_usernameKey_key" ON "User"("usernameKey");

-- CreateIndex
CREATE UNIQUE INDEX "User_platformId_key" ON "User"("platformId");

-- CreateIndex
CREATE INDEX "User_isGuest_lastSeenAt_idx" ON "User"("isGuest", "lastSeenAt");

-- CreateIndex
CREATE INDEX "PlayerProfile_xp_idx" ON "PlayerProfile"("xp" DESC);

-- CreateIndex
CREATE INDEX "PlayerInventory_cosmeticId_idx" ON "PlayerInventory"("cosmeticId");

-- CreateIndex
CREATE INDEX "Cosmetic_slot_active_idx" ON "Cosmetic"("slot", "active");

-- CreateIndex
CREATE INDEX "Role_factionId_idx" ON "Role"("factionId");

-- CreateIndex
CREATE INDEX "PlayerAchievement_achievementId_unlockedAt_idx" ON "PlayerAchievement"("achievementId", "unlockedAt");

-- CreateIndex
CREATE INDEX "PlayerStatistics_roleId_idx" ON "PlayerStatistics"("roleId");

-- CreateIndex
CREATE INDEX "Match_endedAt_idx" ON "Match"("endedAt" DESC);

-- CreateIndex
CREATE INDEX "Match_mode_endedAt_idx" ON "Match"("mode", "endedAt" DESC);

-- CreateIndex
CREATE INDEX "MatchPlayer_userId_matchId_idx" ON "MatchPlayer"("userId", "matchId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchPlayer_matchId_seat_key" ON "MatchPlayer"("matchId", "seat");

-- CreateIndex
CREATE UNIQUE INDEX "MatchPlayer_matchId_userId_key" ON "MatchPlayer"("matchId", "userId");

-- CreateIndex
CREATE INDEX "MatchRole_roleId_idx" ON "MatchRole"("roleId");

-- CreateIndex
CREATE INDEX "GameEvent_matchId_t_idx" ON "GameEvent"("matchId", "t");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_matchId_evidenceId_key" ON "Evidence"("matchId", "evidenceId");

-- CreateIndex
CREATE INDEX "MatchAudit_matchId_type_idx" ON "MatchAudit"("matchId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "MatchAudit_matchId_seq_key" ON "MatchAudit"("matchId", "seq");

-- AddForeignKey
ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerInventory" ADD CONSTRAINT "PlayerInventory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "PlayerProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerInventory" ADD CONSTRAINT "PlayerInventory_cosmeticId_fkey" FOREIGN KEY ("cosmeticId") REFERENCES "Cosmetic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Role" ADD CONSTRAINT "Role_factionId_fkey" FOREIGN KEY ("factionId") REFERENCES "Faction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerAchievement" ADD CONSTRAINT "PlayerAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerAchievement" ADD CONSTRAINT "PlayerAchievement_achievementId_fkey" FOREIGN KEY ("achievementId") REFERENCES "Achievement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerChallenge" ADD CONSTRAINT "PlayerChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerStatistics" ADD CONSTRAINT "PlayerStatistics_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerStatistics" ADD CONSTRAINT "PlayerStatistics_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchPlayer" ADD CONSTRAINT "MatchPlayer_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchPlayer" ADD CONSTRAINT "MatchPlayer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchRole" ADD CONSTRAINT "MatchRole_matchPlayerId_fkey" FOREIGN KEY ("matchPlayerId") REFERENCES "MatchPlayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchRole" ADD CONSTRAINT "MatchRole_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchStatistics" ADD CONSTRAINT "MatchStatistics_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameEvent" ADD CONSTRAINT "GameEvent_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidence" ADD CONSTRAINT "Evidence_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchAudit" ADD CONSTRAINT "MatchAudit_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

