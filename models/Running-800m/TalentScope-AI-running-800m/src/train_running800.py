import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score
import joblib

# 1. Create 300 realistic 800m Running examples
np.random.seed(42)
rows = []

for _ in range(300):
    torso_lean = np.random.uniform(0, 28)       # Ideal: 5 to 12 degrees
    knee_angle = np.random.uniform(80, 150)     # Ideal: 95 to 120 degrees
    overstriding = np.random.choice([0, 1])     # 0 = Good, 1 = Overstriding (injury risk)

    lean_error = abs(torso_lean - 8.5)
    knee_error = abs(knee_angle - 108.0)

    if overstriding == 1 and (lean_error > 8 or knee_error > 20):
        risk = "High"
    elif overstriding == 1 or lean_error > 10 or knee_error > 22:
        risk = "Medium"
    else:
        risk = "Low"

    rows.append([torso_lean, knee_angle, overstriding, risk])

df = pd.DataFrame(rows, columns=["torso_lean", "knee_angle", "overstriding", "injury_risk"])

# 2. Split into 80% training data and 20% test data
X = df[["torso_lean", "knee_angle", "overstriding"]]
y = df["injury_risk"]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

# 3. Train the Random Forest AI Model
model = RandomForestClassifier(n_estimators=100, random_state=42)
model.fit(X_train, y_train)

# 4. Test accuracy and save the trained model
preds = model.predict(X_test)
print("800m Run Model Accuracy:", round(accuracy_score(y_test, preds) * 100, 2), "%")

joblib.dump(model, "models/running800_risk_model.pkl")
print("Saved successfully: models/running800_risk_model.pkl")