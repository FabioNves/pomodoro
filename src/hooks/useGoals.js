"use client";
import { useCallback, useEffect, useState } from "react";
import { apiJson, isSignedIn } from "@/lib/plannerApi";

export function useGoals() {
  const [goals, setGoals] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!isSignedIn()) { setLoading(false); setError("Sign in to save goals and planning reviews."); return; }
    setLoading(true); setError("");
    try {
      const [g, r] = await Promise.all([apiJson("/api/goals"), apiJson("/api/planning-reviews")]);
      setGoals(g); setReviews(r);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const save = async (data) => {
    const goal = await apiJson("/api/goals", { method: data.id ? "PATCH" : "POST", body: JSON.stringify(data) });
    setGoals((old) => [...old.filter((g) => g._id !== goal._id), goal]);
    return goal;
  };
  const remove = async (id) => {
    await apiJson("/api/goals", { method: "DELETE", body: JSON.stringify({ id }) });
    setGoals((old) => old.filter((g) => g._id !== id));
  };
  const saveReview = async (data) => {
    const review = await apiJson("/api/planning-reviews", { method: "PUT", body: JSON.stringify(data) });
    setReviews((old) => [...old.filter((r) => r._id !== review._id), review]);
    if (data.completed) await refresh();
    return review;
  };
  const markReviewDone = async (data) => {
    const review = await apiJson("/api/planning-reviews", { method: "PATCH", body: JSON.stringify(data) });
    setReviews((old) => [...old.filter((r) => r._id !== review._id), review]);
    return review;
  };
  return { goals, reviews, loading, error, refresh, save, remove, saveReview, markReviewDone };
}
