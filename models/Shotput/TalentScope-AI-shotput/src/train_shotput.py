import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score
import joblib

# 1. Create 300 realistic Shot Put examples
np.random.seed(42)
rows = []

for _ in range(300):
    release_angle = np.random.uniform(25, 55)   # Ideal: 38 to 42 degrees
    knee_angle = np.random.uniform(95, 155)     # Ideal: 110 to 125 degrees
    elbow_dropped = np.random.choice([0, 1])    # 0 = Good, 1 = Elbow dropped (risky)

    release_error = abs(release_angle - 40.0)
    knee_error = abs(knee_angle - 115.0)

    if elbow_dropped == 1 and release_error > 10:
        risk = "High"
    elif elbow_dropped == 1 or knee_error > 20 or release_error > 10:
        risk = "Medium"
    else:
        risk = "Low"

    rows.append([release_angle, knee_angle, elbow_dropped, risk])

df = pd.DataFrame(rows, columns=["release_angle", "knee_angle", "elbow_dropped", "injury_risk"])

# 2. Split into 80% training data and 20% test data
X = df[["release_angle", "knee_angle", "elbow_dropped"]]
y = df["injury_risk"]
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

# 3. Train the Random Forest AI Model
model = RandomForestClassifier(n_estimators=100, random_state=42)
model.fit(X_train, y_train)

# 4. Test accuracy and save the trained model
preds = model.predict(X_test)
print("Shot Put Model Accuracy:", round(accuracy_score(y_test, preds) * 100, 2), "%")

joblib.dump(model, "models/shotput_risk_model.pkl")
print("Saved successfully: models/shotput_risk_model.pkl")