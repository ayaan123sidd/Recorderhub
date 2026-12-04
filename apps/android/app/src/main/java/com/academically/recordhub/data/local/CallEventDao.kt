package com.academically.recordhub.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface CallEventDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertCallEvent(event: CallEventEntity): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertBatch(events: List<CallEventEntity>)

    @Update
    suspend fun updateCallEvent(event: CallEventEntity)

    @Query("SELECT * FROM call_events ORDER BY startTime DESC")
    suspend fun getAllEvents(): List<CallEventEntity>

    @Query("SELECT * FROM call_events WHERE startTime >= :cutoffMs ORDER BY startTime DESC")
    suspend fun getEventsSince(cutoffMs: Long): List<CallEventEntity>

    @Query("SELECT * FROM call_events WHERE (recordingPath IS NULL OR recordingPath = '' OR recordingStatus = 'NONE') AND (durationSeconds > 0 OR status = 'ANSWERED') AND startTime >= :cutoffMs AND idempotencyKey NOT LIKE 'WA_%' ORDER BY startTime DESC")
    suspend fun getUnlinkedSimEvents(cutoffMs: Long): List<CallEventEntity>

    @Query("SELECT * FROM call_events WHERE (recordingPath IS NULL OR recordingPath = '' OR recordingStatus = 'NONE') AND (durationSeconds > 0 OR status = 'ANSWERED') AND startTime >= :cutoffMs AND idempotencyKey LIKE 'WA_%' ORDER BY startTime DESC")
    suspend fun getUnlinkedWhatsAppEvents(cutoffMs: Long): List<CallEventEntity>

    @Query("SELECT * FROM call_events WHERE isPrivate = 0 ORDER BY startTime DESC")
    fun getTrackedCallsFlow(): Flow<List<CallEventEntity>>

    @Query("SELECT * FROM call_events WHERE isPrivate = 1 ORDER BY startTime DESC")
    fun getPrivateCallsFlow(): Flow<List<CallEventEntity>>

    @Query("SELECT * FROM call_events WHERE syncStatus = 'PENDING'")
    suspend fun getPendingSyncEvents(): List<CallEventEntity>

    @Query("SELECT * FROM call_events WHERE syncStatus = 'PENDING' OR (recordingPath IS NOT NULL AND recordingPath != '' AND recordingStatus != 'SYNCED')")
    suspend fun getPendingSyncAndRecordingEvents(): List<CallEventEntity>

    @Query("UPDATE call_events SET syncStatus = 'SYNCED' WHERE idempotencyKey IN (:idempotencyKeys)")
    suspend fun markEventsSynced(idempotencyKeys: List<String>)

    @Query("UPDATE call_events SET recordingStatus = :status WHERE idempotencyKey = :idempotencyKey")
    suspend fun updateRecordingStatus(idempotencyKey: String, status: String)

    @Query("UPDATE call_events SET syncStatus = 'PENDING'")
    suspend fun resetAllToPendingSync()

    @Query("UPDATE call_events SET isPrivate = :isPrivate WHERE id = :callId")
    suspend fun setPrivateState(callId: String, isPrivate: Boolean)

    @Query("UPDATE call_events SET disposition = :disposition WHERE id = :callId")
    suspend fun updateDisposition(callId: String, disposition: String)

    @Query("DELETE FROM call_events WHERE idempotencyKey LIKE 'DEMO-%'")
    suspend fun clearDemoData()

    @Query("DELETE FROM call_events")
    suspend fun deleteAllCalls()
}
