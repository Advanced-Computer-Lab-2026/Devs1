import React, { useState, useEffect } from "react";
import {
  getSchedulingPreferences,
  submitSchedulingPreferences,
} from "../api/advisingApi";
import "./schedulingPreferences.css";

const SchedulingPreferencesPage = () => {
  const [preferences, setPreferences] = useState([]);
  const [note, setNote] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [advisingDeadlineStatus, setAdvisingDeadlineStatus] = useState(null);

  useEffect(() => {
    const fetchPreferences = async () => {
      try {
        const response = await getSchedulingPreferences();
        setPreferences(response.data.preferences || []);
        setNote(response.data.note || "");
        setAdvisingDeadlineStatus(response.data.advisingDeadlineStatus);
        setIsLoading(false);
      } catch (err) {
        setError(
          err.response?.data?.message ||
            "Failed to load scheduling preferences. Please try again."
        );
        setIsLoading(false);
      }
    };

    fetchPreferences();
  }, []);

  const handleAddPreference = () => {
    const newPriority = preferences.length > 0 ? Math.max(...preferences.map(p => p.priority)) + 1 : 1;
    setPreferences([
      ...preferences,
      { type: "PREFERRED_DAY", value: "", priority: newPriority },
    ]);
    setSuccessMessage(null);
  };

  const handleRemovePreference = (index) => {
    const newPreferences = preferences.filter((_, i) => i !== index);
    setPreferences(newPreferences);
  };

  const handlePreferenceChange = (index, field, value) => {
    const newPreferences = [...preferences];
    newPreferences[index][field] = value;

    // If priority changed, re-sort
    if (field === "priority") {
      newPreferences[index].priority = Math.max(1, parseInt(value) || 1);
    }

    setPreferences(newPreferences);
  };

  const handleMovePriority = (index, direction) => {
    const newPreferences = [...preferences];
    if (direction === "up" && index > 0) {
      [newPreferences[index], newPreferences[index - 1]] = [
        newPreferences[index - 1],
        newPreferences[index],
      ];
    } else if (direction === "down" && index < newPreferences.length - 1) {
      [newPreferences[index], newPreferences[index + 1]] = [
        newPreferences[index + 1],
        newPreferences[index],
      ];
    }
    setPreferences(newPreferences);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    // Validation
    if (preferences.length === 0) {
      setError("Please add at least one scheduling preference.");
      return;
    }

    const priorityValues = preferences.map((p) => parseInt(p.priority));
    if (new Set(priorityValues).size !== priorityValues.length) {
      setError("Each preference must have a unique priority.");
      return;
    }

    for (const pref of preferences) {
      if (!pref.value) {
        setError("All preferences must have a value specified.");
        return;
      }
    }

    try {
      setIsSaving(true);
      await submitSchedulingPreferences(preferences, note);
      setSuccessMessage(" Scheduling preferences submitted successfully!");
      setError(null);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Failed to save scheduling preferences. Please try again."
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="scheduling-preferences-page">Loading preferences...</div>;
  }

  const isDeadlineOpen = advisingDeadlineStatus === "OPEN";

  return (
    <div className="scheduling-preferences-page">
      <div className="preferences-container">
        <h1>Scheduling Preferences</h1>

        {!isDeadlineOpen && (
          <div className="deadline-warning">
            <p>
              The advising deadline has passed. You can view your submitted preferences
              but cannot make changes.
            </p>
          </div>
        )}

        {error && <div className="error-message">{error}</div>}
        {successMessage && <div className="success-message">{successMessage}</div>}

        <form onSubmit={handleSave}>
          <div className="preferences-section">
            <h2>Scheduling Preferences</h2>
            <p className="section-description">
              Add your scheduling preferences in order of priority. The first preference
              will be the highest priority.
            </p>

            {preferences.length === 0 ? (
              <p className="no-preferences">No preferences added yet.</p>
            ) : (
              <div className="preferences-list">
                {preferences.map((pref, index) => (
                  <div key={index} className="preference-item">
                    <div className="preference-rank">
                      <span className="rank-number">{index + 1}</span>
                    </div>

                    <div className="preference-fields">
                      <div className="form-group">
                        <label htmlFor={`type-${index}`}>Type</label>
                        <select
                          id={`type-${index}`}
                          value={pref.type}
                          onChange={(e) =>
                            handlePreferenceChange(index, "type", e.target.value)
                          }
                          disabled={!isDeadlineOpen}
                        >
                          <option value="PREFERRED_DAY">Preferred Day</option>
                          <option value="AVOIDED_DAY">Avoided Day</option>
                          <option value="PREFERRED_TIME_RANGE">Preferred Time Range</option>
                          <option value="AVOIDED_TIME_RANGE">Avoided Time Range</option>
                          <option value="PREFERRED_GROUP">Preferred Group</option>
                          <option value="DESIRED_DAY_OFF">Desired Day Off</option>
                        </select>
                      </div>

                      <div className="form-group">
                        <label htmlFor={`value-${index}`}>Value</label>
                        <input
                          id={`value-${index}`}
                          type="text"
                          value={pref.value}
                          onChange={(e) =>
                            handlePreferenceChange(index, "value", e.target.value)
                          }
                          placeholder="e.g., Monday, 9:00 AM - 12:00 PM, Group A"
                          disabled={!isDeadlineOpen}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor={`priority-${index}`}>Priority</label>
                        <input
                          id={`priority-${index}`}
                          type="number"
                          min="1"
                          value={pref.priority}
                          onChange={(e) =>
                            handlePreferenceChange(index, "priority", e.target.value)
                          }
                          disabled={!isDeadlineOpen}
                        />
                      </div>
                    </div>

                    <div className="preference-actions">
                      {isDeadlineOpen && (
                        <>
                          <button
                            type="button"
                            className="move-btn up"
                            onClick={() => handleMovePriority(index, "up")}
                            disabled={index === 0}
                            title="Move up in priority"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="move-btn down"
                            onClick={() => handleMovePriority(index, "down")}
                            disabled={index === preferences.length - 1}
                            title="Move down in priority"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="delete-btn"
                            onClick={() => handleRemovePreference(index)}
                            title="Remove preference"
                          >
                            ✕
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isDeadlineOpen && (
              <button
                type="button"
                className="add-preference-btn"
                onClick={handleAddPreference}
              >
                + Add Preference
              </button>
            )}
          </div>

          <div className="note-section">
            <h2>Additional Notes</h2>
            <p className="section-description">
              Add any additional notes or context for your advisor.
            </p>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Enter any additional notes for your advisor..."
              disabled={!isDeadlineOpen}
              className="note-textarea"
              rows="4"
            />
          </div>

          {isDeadlineOpen && (
            <div className="form-actions">
              <button
                type="submit"
                className="save-btn"
                disabled={isSaving || !isDeadlineOpen}
              >
                {isSaving ? "Saving..." : "Save Preferences"}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

export default SchedulingPreferencesPage;
